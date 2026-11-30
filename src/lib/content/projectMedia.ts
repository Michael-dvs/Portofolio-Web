import type { ImageMetadata } from 'astro';
import { getLocalImageAsset } from '@/lib/assets/localAssets';
import type { AssetAppearanceSettings } from '@/lib/content/opticalSizing';
import type { Project, PublicAsset } from '@/lib/content/schema';

export type ProjectMediaPurpose =
  | 'project_logo'
  | 'project_cover'
  | 'hero_media'
  | 'gallery'
  | 'architecture_diagram';

export interface ResolvedProjectMediaItem {
  asset: PublicAsset;
  sourceKey: string;
  purpose: ProjectMediaPurpose;
  localImage: ImageMetadata | null;
  remoteUrl: string | null;
  displayName: string | null;
  alt: string;
  caption: string | null;
  width: number | null;
  height: number | null;
  normalizedWidth: number | null;
  normalizedHeight: number | null;
  mimeType: string;
  appearanceSettings: AssetAppearanceSettings | null;
}

export interface ResolvedProjectMedia {
  /** Application icon / brand mark shown beside the project title (never enlarged to hero). */
  logo: ResolvedProjectMediaItem | null;
  /** Listing cover used on Homepage Selected Work & Project Archive (/projects). */
  cover: ResolvedProjectMediaItem | null;
  /** Primary visual on the dedicated project page (/projects/[slug]). */
  hero: ResolvedProjectMediaItem | null;
  /** Ordered application screenshots for the dedicated gallery (deduplicated against hero). */
  gallery: ResolvedProjectMediaItem[];
  /** Ordered technical / architecture diagrams. */
  diagrams: ResolvedProjectMediaItem[];
  /** True when at least one non-logo product visual exists in CMS data. */
  hasProductVisuals: boolean;
}

const PROJECT_MEDIA_PURPOSE_SET = new Set<string>([
  'project_logo',
  'project_cover',
  'hero_media',
  'gallery',
  'architecture_diagram',
]);

/**
 * Conservative heuristic to detect a square application icon/logo that was accidentally
 * assigned to `hero_media` before explicit `project_logo` links were configured.
 */
export function isLikelySquareLogoAsset(asset: {
  sourceKey?: string | null;
  displayName?: string | null;
  altText?: string | null;
  kind?: string | null;
  width?: number | null;
  height?: number | null;
}): boolean {
  if (
    asset.kind === 'institution_logo' ||
    asset.kind === 'company_logo' ||
    asset.kind === 'issuer_logo' ||
    asset.kind === 'brand_asset' ||
    asset.kind === 'tech_icon' ||
    asset.kind === 'functional_icon'
  ) {
    return true;
  }

  const w = asset.width ?? 0;
  const h = asset.height ?? 0;
  const isNearSquare = w > 0 && h > 0 && Math.abs(w - h) / Math.max(w, h) <= 0.12;
  if (!isNearSquare) return false;

  const text = `${asset.sourceKey ?? ''} ${asset.displayName ?? ''} ${asset.altText ?? ''}`.toLowerCase();
  return /\b(icon|logo|emblem|brand\s*mark|app\s*icon)\b/.test(text) || /[-_]icon[-_]|^a-icon-/.test(text);
}

function toResolvedItem(asset: PublicAsset): ResolvedProjectMediaItem | null {
  if (!PROJECT_MEDIA_PURPOSE_SET.has(asset.purpose)) return null;
  const localImage = getLocalImageAsset(asset.sourceKey);
  const remoteUrl = !localImage && asset.publicUrl ? asset.publicUrl : null;
  if (!localImage && !remoteUrl) return null;

  return {
    asset,
    sourceKey: asset.sourceKey,
    purpose: asset.purpose as ProjectMediaPurpose,
    localImage,
    remoteUrl,
    displayName: asset.displayName ?? null,
    alt: asset.altText,
    caption: asset.caption ?? null,
    width: asset.width ?? null,
    height: asset.height ?? null,
    normalizedWidth: asset.normalizedWidth ?? null,
    normalizedHeight: asset.normalizedHeight ?? null,
    mimeType: asset.mimeType,
    appearanceSettings: (asset.appearanceSettings as AssetAppearanceSettings | undefined) ?? null,
  };
}

/**
 * Canonical single source of truth for resolving project media across:
 * - Homepage Selected Work
 * - Project Archive (/projects)
 * - Dedicated Project Pages (/projects/[slug])
 * - Private Project Preview (/admin/preview/projects/[slug])
 *
 * Guarantees:
 * - Only approved & published assets are present in public snapshots (enforced by loader/RLS).
 * - Application logos (`project_logo`) are NEVER enlarged into hero screenshots or listing covers.
 * - Legacy square icon assets accidentally linked as `hero_media` are safely demoted to `logo`
 *   when no explicit `project_logo` exists, preventing giant oversized logos.
 * - Gallery items are ordered deterministically by `sortOrder` and deduplicated against `hero`.
 */
export function resolveProjectMedia(
  project: Pick<Project, 'sourceKey'>,
  assets: PublicAsset[]
): ResolvedProjectMedia {
  const projectAssets = assets
    .filter(
      (asset) =>
        asset.entityType === 'project' &&
        asset.entitySourceKey === project.sourceKey &&
        PROJECT_MEDIA_PURPOSE_SET.has(asset.purpose)
    )
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const byPurpose = (purpose: ProjectMediaPurpose): ResolvedProjectMediaItem[] => {
    const items: ResolvedProjectMediaItem[] = [];
    const seen = new Set<string>();
    for (const asset of projectAssets) {
      if (asset.purpose !== purpose) continue;
      if (seen.has(asset.sourceKey)) continue;
      const resolved = toResolvedItem(asset);
      if (resolved) {
        seen.add(asset.sourceKey);
        items.push(resolved);
      }
    }
    return items;
  };

  let logo: ResolvedProjectMediaItem | null = byPurpose('project_logo')[0] ?? null;
  const coverCandidate = byPurpose('project_cover')[0] ?? null;
  let heroCandidate = byPurpose('hero_media')[0] ?? null;
  const galleryCandidates = byPurpose('gallery');
  const diagramCandidates = byPurpose('architecture_diagram');

  // Defensive safeguard: never blow up an unmistakable square app icon into a full-width hero
  if (heroCandidate && isLikelySquareLogoAsset(heroCandidate.asset)) {
    if (!logo) {
      logo = heroCandidate;
    }
    heroCandidate = null;
  }

  // Listing cover precedence: project_cover -> hero_media -> first gallery -> first diagram -> null
  const cover =
    coverCandidate ??
    heroCandidate ??
    galleryCandidates[0] ??
    diagramCandidates[0] ??
    null;

  // Detail hero precedence: hero_media -> project_cover -> first gallery -> first diagram -> null
  const hero =
    heroCandidate ??
    coverCandidate ??
    galleryCandidates[0] ??
    diagramCandidates[0] ??
    null;

  // Deduplicate gallery against the primary hero screenshot (unless hero came from another sourceKey)
  const gallery = galleryCandidates.filter((item) => !hero || item.sourceKey !== hero.sourceKey);
  const diagrams = diagramCandidates.filter((item) => !hero || item.sourceKey !== hero.sourceKey);

  return {
    logo,
    cover,
    hero,
    gallery,
    diagrams,
    hasProductVisuals: Boolean(cover || hero || gallery.length > 0 || diagrams.length > 0),
  };
}

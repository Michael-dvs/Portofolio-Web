import { describe, expect, it, beforeEach } from 'vitest';
import {
  isLikelySquareLogoAsset,
  resolveProjectMedia,
} from '@/lib/content/projectMedia';
import { assemblePublicSiteContent } from '@/lib/content/loader';
import { getSanitizedFixtureDataset } from '@/lib/content/fixture';
import type { PublicAsset } from '@/lib/content/schema';
import { resetTestStore, getTestStore } from '@/lib/admin/testStore';
import {
  linkMediaAsset,
  listLinkedMediaForEntity,
  updateMediaLinkRole,
  unlinkMediaAsset,
} from '@/lib/admin/mediaRepository';
import type { RepoContext } from '@/lib/admin/repository';

const testCtx: RepoContext = {
  admin: {
    userId: 'test-admin-id',
    email: 'admin@example.test',
    role: 'owner',
    isTestMode: true,
  },
  supabase: null,
};

function makeAsset(overrides: Partial<PublicAsset> & { sourceKey: string; purpose: PublicAsset['purpose'] }): PublicAsset {
  return {
    sourceKey: overrides.sourceKey,
    displayName: overrides.displayName ?? overrides.sourceKey,
    bucket: 'portfolio-public',
    objectPath: `projects/${overrides.sourceKey.toLowerCase()}.webp`,
    publicUrl: `https://example.supabase.co/storage/v1/object/public/portfolio-public/projects/${overrides.sourceKey.toLowerCase()}.webp`,
    kind: overrides.kind ?? 'project_image',
    mimeType: overrides.mimeType ?? 'image/webp',
    altText: overrides.altText ?? `${overrides.sourceKey} preview`,
    caption: overrides.caption ?? null,
    width: overrides.width ?? 1280,
    height: overrides.height ?? 800,
    normalizedWidth: overrides.normalizedWidth ?? null,
    normalizedHeight: overrides.normalizedHeight ?? null,
    approvalState: 'approved',
    editorialState: 'published',
    entityType: 'project',
    entitySourceKey: overrides.entitySourceKey ?? 'P-MUS',
    purpose: overrides.purpose,
    sortOrder: overrides.sortOrder ?? 0,
  };
}

describe('Project Media Resolver & Semantic Roles', () => {
  it('resolves explicit project_logo, project_cover, hero_media, gallery, and architecture_diagram cleanly', () => {
    const assets: PublicAsset[] = [
      makeAsset({ sourceKey: 'A-LOGO', purpose: 'project_logo', width: 512, height: 512, kind: 'brand_asset' }),
      makeAsset({ sourceKey: 'A-COVER', purpose: 'project_cover', width: 1200, height: 800 }),
      makeAsset({ sourceKey: 'A-HERO', purpose: 'hero_media', width: 1440, height: 900 }),
      makeAsset({ sourceKey: 'A-GAL-2', purpose: 'gallery', sortOrder: 2 }),
      makeAsset({ sourceKey: 'A-GAL-1', purpose: 'gallery', sortOrder: 1 }),
      makeAsset({ sourceKey: 'A-DIAG-1', purpose: 'architecture_diagram', sortOrder: 0 }),
    ];

    const resolved = resolveProjectMedia({ sourceKey: 'P-MUS' }, assets);
    expect(resolved.logo?.sourceKey).toBe('A-LOGO');
    expect(resolved.cover?.sourceKey).toBe('A-COVER');
    expect(resolved.hero?.sourceKey).toBe('A-HERO');
    expect(resolved.gallery.map((g) => g.sourceKey)).toEqual(['A-GAL-1', 'A-GAL-2']);
    expect(resolved.diagrams.map((d) => d.sourceKey)).toEqual(['A-DIAG-1']);
    expect(resolved.hasProductVisuals).toBe(true);
  });

  it('never enlarges a project_logo into hero or cover when no product screenshots exist', () => {
    const assets: PublicAsset[] = [
      makeAsset({ sourceKey: 'A-ONLY-LOGO', purpose: 'project_logo', width: 512, height: 512 }),
    ];
    const resolved = resolveProjectMedia({ sourceKey: 'P-MUS' }, assets);
    expect(resolved.logo?.sourceKey).toBe('A-ONLY-LOGO');
    expect(resolved.cover).toBeNull();
    expect(resolved.hero).toBeNull();
    expect(resolved.gallery).toEqual([]);
    expect(resolved.hasProductVisuals).toBe(false);
  });

  it('defensively demotes a square app icon accidentally assigned as hero_media and promotes first gallery screenshot', () => {
    const assets: PublicAsset[] = [
      makeAsset({
        sourceKey: 'A-MUSIC-WAILS-ICON-S7T0',
        displayName: 'Music Wails Icon',
        altText: 'Music Wails Icon',
        purpose: 'hero_media',
        width: 1024,
        height: 1024,
      }),
      makeAsset({
        sourceKey: 'A-MUS-SCREEN-1',
        displayName: 'Music-Wails Main Window',
        purpose: 'gallery',
        sortOrder: 0,
        width: 1262,
        height: 947,
      }),
      makeAsset({
        sourceKey: 'A-MUS-SCREEN-2',
        displayName: 'Music-Wails Playlist View',
        purpose: 'gallery',
        sortOrder: 1,
        width: 1260,
        height: 950,
      }),
    ];

    const resolved = resolveProjectMedia({ sourceKey: 'P-MUS' }, assets);
    // Icon is demoted to logo, never enlarged as hero
    expect(resolved.logo?.sourceKey).toBe('A-MUSIC-WAILS-ICON-S7T0');
    // Hero and cover fall back cleanly to first gallery screenshot
    expect(resolved.hero?.sourceKey).toBe('A-MUS-SCREEN-1');
    expect(resolved.cover?.sourceKey).toBe('A-MUS-SCREEN-1');
    // Gallery excludes the promoted hero to avoid duplication
    expect(resolved.gallery.map((g) => g.sourceKey)).toEqual(['A-MUS-SCREEN-2']);
  });

  it('does NOT misclassify a legitimate near-square product screenshot as an app icon', () => {
    expect(
      isLikelySquareLogoAsset({
        sourceKey: 'A-WIN-HERO',
        displayName: 'Windexer Analysis Panel',
        altText: 'Windexer JavaFX AI Analysis panel powered by local Ollama Qwen2 model',
        kind: 'project_image',
        width: 1318,
        height: 1310,
      })
    ).toBe(false);

    expect(
      isLikelySquareLogoAsset({
        sourceKey: 'A-ICON-WINDEXER-3M0K',
        displayName: 'Icon Windexer',
        altText: 'Icon Windexer',
        kind: 'project_image',
        width: 1080,
        height: 1080,
      })
    ).toBe(true);
  });

  it('excludes unapproved or draft assets from public site content snapshots', () => {
    const fixture = getSanitizedFixtureDataset();
    const withPrivate = {
      ...fixture,
      assets: [
        ...fixture.assets,
        {
          ...makeAsset({ sourceKey: 'A-PRIVATE-GALLERY', purpose: 'gallery', entitySourceKey: 'P-MUS' }),
          approvalState: 'pending' as unknown as 'approved',
          editorialState: 'draft' as unknown as 'published',
        },
      ],
    };
    const assembled = assemblePublicSiteContent(withPrivate, 'fixture');
    expect(assembled.assets.some((a) => a.sourceKey === 'A-PRIVATE-GALLERY')).toBe(false);
  });
});

describe('CMS Project Media Link Cardinality & Role Switching', () => {
  beforeEach(() => {
    resetTestStore();
  });

  it('enforces <= 1 active project_logo / project_cover / hero_media and supports changing role without re-upload', async () => {
    const store = getTestStore();
    const assetA = store.assets[0]!;
    const assetB = store.assets[1]!;
    expect(assetA).toBeDefined();
    expect(assetB).toBeDefined();

    // Link assetA as project_logo
    const linkA = await linkMediaAsset(testCtx, {
      assetId: assetA.id,
      entityType: 'project',
      entitySourceKey: 'P-MUS',
      purpose: 'project_logo',
    });
    expect(linkA.purpose).toBe('project_logo');

    // Linking assetB as project_logo replaces assetA's link (singleton) while preserving assetA in store
    const linkB = await linkMediaAsset(testCtx, {
      assetId: assetB.id,
      entityType: 'project',
      entitySourceKey: 'P-MUS',
      purpose: 'project_logo',
    });
    const logosAfterReplace = await listLinkedMediaForEntity(testCtx, 'project', 'P-MUS', 'project_logo');
    expect(logosAfterReplace).toHaveLength(1);
    expect(logosAfterReplace[0]?.assetId).toBe(assetB.id);
    expect(store.assets.some((a) => a.id === assetA.id)).toBe(true);

    // Change linkB role from project_logo -> gallery without re-upload
    const moved = await updateMediaLinkRole(testCtx, {
      linkId: linkB.id,
      purpose: 'gallery',
    });
    expect(moved.purpose).toBe('gallery');

    const logosAfterMove = await listLinkedMediaForEntity(testCtx, 'project', 'P-MUS', 'project_logo');
    const galleryAfterMove = await listLinkedMediaForEntity(testCtx, 'project', 'P-MUS', 'gallery');
    expect(logosAfterMove).toHaveLength(0);
    expect(galleryAfterMove.some((g) => g.linkId === linkB.id)).toBe(true);

    // Unlink preserves underlying asset
    await unlinkMediaAsset(testCtx, linkB.id);
    expect(store.assets.some((a) => a.id === assetB.id)).toBe(true);
  });
});

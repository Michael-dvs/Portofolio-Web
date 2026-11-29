import type { Experience, PublicAsset, RegistryAsset } from './schema';
import { resolveRegistryAssetByRef } from './assetRegistry';

export type BuiltinBrandKey = 'bni' | 'gunadarma' | 'ibm';

const BUILTIN_BRAND_SET = new Set<string>(['bni', 'gunadarma', 'ibm']);

export interface ExperienceOrgGroup {
  normalizedOrgKey: string;
  organization: string;
  roles: Experience[];
}

export type ResolvedGroupLogo =
  | { kind: 'custom'; asset: PublicAsset }
  | { kind: 'registry'; asset: RegistryAsset }
  | { kind: 'builtin'; brand: BuiltinBrandKey }
  | { kind: 'none' };

/**
 * Canonical normalization for grouping experience roles under one organization card.
 */
export function normalizeOrganizationKey(organization: string): string {
  return organization.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Group non-supplementary experiences by normalized organization name while
 * preserving first-appearance sortOrder across organizations and within roles.
 */
export function groupPrimaryExperiences(experiences: Experience[]): ExperienceOrgGroup[] {
  const primary = experiences.filter((exp) => !exp.isSupplementary);
  const groups: ExperienceOrgGroup[] = [];
  const groupByKey = new Map<string, ExperienceOrgGroup>();

  for (const exp of primary) {
    const normalizedOrgKey = normalizeOrganizationKey(exp.organization);
    const existing = groupByKey.get(normalizedOrgKey);
    if (existing) {
      existing.roles.push(exp);
    } else {
      const created: ExperienceOrgGroup = {
        normalizedOrgKey,
        organization: exp.organization.trim(),
        roles: [exp],
      };
      groupByKey.set(normalizedOrgKey, created);
      groups.push(created);
    }
  }

  return groups;
}

/**
 * Resolve organization logo strictly from CMS state:
 * 1. Linked custom media asset with purpose === 'institution_logo'
 * 2. First role in group with built-in institutionLogoKey ('bni' | 'gunadarma' | 'ibm')
 * 3. 'none' when unset or explicitly set to 'none' (no hardcoded fallback)
 */
export function resolveGroupInstitutionLogo(
  group: ExperienceOrgGroup,
  assets: PublicAsset[] = [],
  registryAssets: RegistryAsset[] = []
): ResolvedGroupLogo {
  const roleOrder = new Map(group.roles.map((r, i) => [r.sourceKey, i]));

  // 1. Explicit custom asset reference (asset:<SOURCE_KEY>) on any role
  for (const role of group.roles) {
    const raw = role.institutionLogoKey?.trim() ?? null;
    if (!raw || raw.toLowerCase() === 'none') continue;
    const registryAsset = resolveRegistryAssetByRef(raw, registryAssets);
    if (registryAsset && registryAsset.publicUrl) {
      return { kind: 'registry', asset: registryAsset };
    }
  }

  // 2. Linked custom media asset with purpose === 'institution_logo'
  const customLogoAsset = assets
    .filter(
      (a) =>
        a.entityType === 'experience' &&
        roleOrder.has(a.entitySourceKey) &&
        a.purpose === 'institution_logo'
    )
    .sort((a, b) => {
      const rDiff = (roleOrder.get(a.entitySourceKey) ?? 0) - (roleOrder.get(b.entitySourceKey) ?? 0);
      if (rDiff !== 0) return rDiff;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    })[0];

  if (customLogoAsset) {
    return { kind: 'custom', asset: customLogoAsset };
  }

  // 3. Built-in institutionLogoKey ('bni' | 'gunadarma' | 'ibm')
  for (const role of group.roles) {
    const raw = role.institutionLogoKey?.trim().toLowerCase() ?? null;
    if (!raw || raw === 'none') continue;
    if (BUILTIN_BRAND_SET.has(raw)) {
      return { kind: 'builtin', brand: raw as BuiltinBrandKey };
    }
  }

  return { kind: 'none' };
}

/**
 * Optional factual organization context subtitle.
 */
export function resolveGroupContextSubtitle(organization: string): string | null {
  const lower = normalizeOrganizationKey(organization);
  if (lower.includes('bank negara indonesia') || lower.includes('(bni)')) {
    return 'Enterprise Banking Systems';
  }
  if (lower.includes('lepkom') || lower.includes('gunadarma')) {
    return 'Informatics Laboratory & Technical Courses';
  }
  return null;
}

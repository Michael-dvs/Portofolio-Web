import type { PublicAsset, RegistryAsset } from './schema';
import type { TechIconKey } from '@/lib/ui/icons';

export interface BuiltInTechIconMeta {
  key: TechIconKey;
  label: string;
  group: 'brand' | 'functional';
}

export const BUILT_IN_TECH_ICONS: readonly BuiltInTechIconMeta[] = [
  { key: 'go', label: 'Go', group: 'brand' },
  { key: 'python', label: 'Python', group: 'brand' },
  { key: 'java', label: 'Java', group: 'brand' },
  { key: 'typescript', label: 'TypeScript', group: 'brand' },
  { key: 'javascript', label: 'JavaScript', group: 'brand' },
  { key: 'react', label: 'React', group: 'brand' },
  { key: 'nextjs', label: 'Next.js', group: 'brand' },
  { key: 'wails', label: 'Wails', group: 'brand' },
  { key: 'ollama', label: 'Ollama', group: 'brand' },
  { key: 'postgresql', label: 'PostgreSQL', group: 'brand' },
  { key: 'docker', label: 'Docker', group: 'brand' },
  { key: 'git', label: 'Git', group: 'brand' },
  { key: 'n8n', label: 'n8n', group: 'brand' },
  { key: 'rest-apis', label: 'REST APIs', group: 'functional' },
  { key: 'slm', label: 'Small Language Models', group: 'functional' },
  { key: 'qlora', label: 'QLoRA', group: 'functional' },
  { key: 'gguf', label: 'GGUF', group: 'functional' },
  { key: 'llm-integration', label: 'LLM Integration', group: 'functional' },
  { key: 'microservices', label: 'Microservices', group: 'functional' },
  { key: 'monitoring', label: 'Monitoring', group: 'functional' },
  { key: 'log-analysis', label: 'Log Analysis', group: 'functional' },
  { key: 'troubleshooting', label: 'Troubleshooting', group: 'functional' },
  { key: 'javafx', label: 'JavaFX', group: 'functional' },
  { key: 'sql', label: 'SQL', group: 'functional' },
  { key: 'pdf-parsing', label: 'PDF Parsing', group: 'functional' },
  { key: 'regex', label: 'Regular Expressions', group: 'functional' },
  { key: 'workflow-integration', label: 'Workflow Integration', group: 'functional' },
];

export type BuiltInLogoKey = 'bni' | 'gunadarma' | 'ibm';

export interface BuiltInLogoMeta {
  key: BuiltInLogoKey;
  label: string;
  organization: string;
}

export const BUILT_IN_INSTITUTION_LOGOS: readonly BuiltInLogoMeta[] = [
  { key: 'bni', label: 'BNI', organization: 'PT Bank Negara Indonesia (Persero) Tbk.' },
  { key: 'gunadarma', label: 'Universitas Gunadarma / LePKom', organization: 'Universitas Gunadarma' },
  { key: 'ibm', label: 'IBM', organization: 'IBM SkillsBuild / Generative AI' },
];

const BUILT_IN_TECH_SET = new Set<string>(BUILT_IN_TECH_ICONS.map((i) => i.key));
const BUILT_IN_LOGO_SET = new Set<string>(BUILT_IN_INSTITUTION_LOGOS.map((l) => l.key));

export function isBuiltInTechIcon(value: string | null | undefined): value is TechIconKey {
  return Boolean(value && BUILT_IN_TECH_SET.has(value));
}

export function isBuiltInLogoKey(value: string | null | undefined): value is BuiltInLogoKey {
  return Boolean(value && BUILT_IN_LOGO_SET.has(value));
}

export function isCustomAssetRef(value: string | null | undefined): value is string {
  return Boolean(value && /^asset:[A-Z0-9_-]{2,80}$/.test(value.trim()));
}

export function extractCustomAssetSourceKey(value: string | null | undefined): string | null {
  if (!isCustomAssetRef(value)) return null;
  return value.trim().slice('asset:'.length);
}

export function resolveRegistryAssetByRef(
  ref: string | null | undefined,
  registryAssets: readonly RegistryAsset[] = []
): RegistryAsset | null {
  const sourceKey = extractCustomAssetSourceKey(ref);
  if (!sourceKey) return null;
  return registryAssets.find((a) => a.sourceKey === sourceKey && Boolean(a.publicUrl)) ?? null;
}

export type ResolvedBrandOrCustomLogo =
  | { type: 'builtin'; brand: BuiltInLogoKey }
  | {
      type: 'custom';
      url: string;
      alt: string;
      sourceKey: string;
      width: number | null;
      height: number | null;
      mimeType?: string;
      appearance?: RegistryAsset['appearanceSettings'];
    }
  | { type: 'none' };

/**
 * Resolves a logo reference (built-in key, 'asset:<SOURCE_KEY>', 'none', or linked PublicAsset)
 * cleanly without broken images.
 */
export function resolveDynamicLogo(params: {
  logoKey?: string | null;
  linkedLogoAsset?: PublicAsset | null;
  registryAssets?: readonly RegistryAsset[];
  fallbackBrand?: BuiltInLogoKey | null;
}): ResolvedBrandOrCustomLogo {
  const { logoKey, linkedLogoAsset, registryAssets = [], fallbackBrand = null } = params;

  if (logoKey === 'none') {
    return { type: 'none' };
  }

  if (isCustomAssetRef(logoKey)) {
    const found = resolveRegistryAssetByRef(logoKey, registryAssets);
    if (found && found.publicUrl) {
      return {
        type: 'custom',
        url: found.publicUrl,
        alt: found.altText || found.displayName || found.sourceKey,
        sourceKey: found.sourceKey,
        width: found.normalizedWidth ?? found.width,
        height: found.normalizedHeight ?? found.height,
        mimeType: found.mimeType,
        appearance: found.appearanceSettings,
      };
    }
    return { type: 'none' };
  }

  if (isBuiltInLogoKey(logoKey)) {
    return { type: 'builtin', brand: logoKey };
  }

  if (linkedLogoAsset?.publicUrl) {
    return {
      type: 'custom',
      url: linkedLogoAsset.publicUrl,
      alt: linkedLogoAsset.altText || linkedLogoAsset.displayName || linkedLogoAsset.sourceKey,
      sourceKey: linkedLogoAsset.sourceKey,
      width: linkedLogoAsset.normalizedWidth ?? linkedLogoAsset.width,
      height: linkedLogoAsset.normalizedHeight ?? linkedLogoAsset.height,
      mimeType: linkedLogoAsset.mimeType,
      appearance: linkedLogoAsset.appearanceSettings,
    };
  }

  if (fallbackBrand) {
    return { type: 'builtin', brand: fallbackBrand };
  }

  return { type: 'none' };
}

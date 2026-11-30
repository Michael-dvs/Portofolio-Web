import { z } from 'zod';
import {
  ApprovedMetricSchema,
  CredentialGroupSchema,
  EditorialStateSchema,
  EducationSchema,
  EvidenceLinkSchema,
  PathwaySummarySchema,
  SafeHttpsUrlSchema,
  SeoSchema,
  SlugSchema,
  SocialLinkSchema,
} from '@/lib/content/schema';

export const ALLOWED_TECH_ICON_KEYS = [
  'go',
  'python',
  'java',
  'typescript',
  'javascript',
  'react',
  'nextjs',
  'wails',
  'ollama',
  'postgresql',
  'docker',
  'git',
  'n8n',
  'rest-apis',
  'slm',
  'qlora',
  'gguf',
  'llm-integration',
  'microservices',
  'monitoring',
  'log-analysis',
  'troubleshooting',
  'javafx',
  'sql',
  'pdf-parsing',
  'regex',
  'workflow-integration',
] as const;

export const TechIconKeySchema = z.enum(ALLOWED_TECH_ICON_KEYS);

export const CUSTOM_ASSET_REF_REGEX = /^asset:[A-Z0-9_-]{2,80}$/;

/**
 * Accepts a built-in tech/functional icon key, 'none', or a custom uploaded asset reference ('asset:<SOURCE_KEY>').
 */
export const DynamicSkillIconRefSchema = z
  .string()
  .trim()
  .refine(
    (v) =>
      v === 'none' ||
      (ALLOWED_TECH_ICON_KEYS as readonly string[]).includes(v) ||
      CUSTOM_ASSET_REF_REGEX.test(v),
    'Icon must be a built-in icon key, "none", or a valid custom asset reference (asset:<KEY>).'
  );

export const ALLOWED_LOGO_KEYS = ['bni', 'gunadarma', 'ibm', 'none'] as const;

/**
 * Accepts a built-in institution logo key, 'none', or a custom uploaded logo asset reference ('asset:<SOURCE_KEY>').
 */
export const DynamicLogoRefSchema = z
  .string()
  .trim()
  .refine(
    (v) =>
      v === '' ||
      (ALLOWED_LOGO_KEYS as readonly string[]).includes(v) ||
      CUSTOM_ASSET_REF_REGEX.test(v),
    'Logo must be a built-in institution logo, "none", or a valid custom asset reference (asset:<KEY>).'
  )
  .nullable()
  .optional()
  .transform((v) => (!v || v === 'none' ? null : v));

export const MEDIA_CATEGORIES = [
  'profile',
  'experience',
  'projects',
  'research',
  'certificates',
  'documents',
  'logos',
  'icons',
] as const;

export const MediaCategorySchema = z.enum(MEDIA_CATEGORIES);

export const ASSET_KINDS = [
  'portrait',
  'project_image',
  'cv_pdf',
  'certificate',
  'certificate_pdf',
  'experience_photo',
  'innovation_photo',
  'institution_logo',
  'og_image',
  'tech_icon',
  'functional_icon',
  'company_logo',
  'issuer_logo',
  'brand_asset',
] as const;

export const REGISTRY_ICON_KINDS = ['tech_icon', 'functional_icon'] as const;
export const REGISTRY_LOGO_KINDS = [
  'institution_logo',
  'company_logo',
  'issuer_logo',
  'brand_asset',
] as const;
export const REGISTRY_ASSET_KINDS = [...REGISTRY_ICON_KINDS, ...REGISTRY_LOGO_KINDS] as const;

export const ASSET_ENTITY_TYPES = [
  'profile',
  'experience',
  'project',
  'innovation',
  'credential',
  'expertise',
] as const;

export const ASSET_PURPOSES = [
  'hero_portrait',
  'public_cv',
  'project_logo',
  'project_cover',
  'hero_media',
  'gallery',
  'architecture_diagram',
  'experience_photo',
  'award_photo',
  'certificate_preview',
  'certificate_pdf',
  'institution_logo',
  'skill_icon',
  'education_logo',
  'pathway_logo',
  'issuer_logo',
] as const;

export const PROJECT_MEDIA_PURPOSES = [
  'project_logo',
  'project_cover',
  'hero_media',
  'gallery',
  'architecture_diagram',
] as const;

export const PROJECT_SINGLETON_PURPOSES = [
  'project_logo',
  'project_cover',
  'hero_media',
] as const;

/**
 * Prevent open redirects: allow only safe internal /admin paths.
 */
export function sanitizeAdminNextPath(raw: string | null | undefined): string {
  if (!raw) return '/admin';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/admin')) return '/admin';
  if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) {
    return '/admin';
  }
  if (trimmed === '/admin/login' || trimmed.startsWith('/admin/login?')) {
    return '/admin';
  }
  return trimmed;
}

/**
 * Reject raw HTML / script injection in plain text or constrained Markdown fields.
 */
export function assertNoUnsafeMarkup(value: string, fieldName: string): string {
  const forbidden =
    /<\s*script\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|javascript:|vbscript:|on[a-z]+\s*=/i;
  if (forbidden.test(value)) {
    throw new Error(`${fieldName} contains disallowed HTML or executable markup.`);
  }
  return value;
}

const SafeText = (maxLen = 4000) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLen)
    .refine(
      (v) =>
        !/<\s*script\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|javascript:|vbscript:|on[a-z]+\s*=/i.test(
          v
        ),
      'Disallowed HTML or script content detected.'
    );

const SafeOptionalText = (maxLen = 4000) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .refine(
      (v) =>
        !/<\s*script\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|javascript:|vbscript:|on[a-z]+\s*=/i.test(
          v
        ),
      'Disallowed HTML or script content detected.'
    )
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

export const ContentBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('heading'),
    text: SafeText(200),
  }),
  z.object({
    type: z.literal('paragraph'),
    text: SafeText(4000),
  }),
  z.object({
    type: z.literal('list'),
    title: SafeOptionalText(160),
    items: z.array(SafeText(400)).min(1).max(20),
  }),
  z.object({
    type: z.literal('decision'),
    title: SafeText(200),
    rationale: SafeText(2000),
    tradeoff: SafeOptionalText(1000),
  }),
  z.object({
    type: z.literal('code'),
    language: z.string().trim().max(32).default('text'),
    caption: SafeOptionalText(200),
    code: z.string().min(1).max(6000),
  }),
  z.object({
    type: z.literal('media_ref'),
    assetSourceKey: z.string().trim().min(1).max(120),
    caption: SafeOptionalText(300),
  }),
  z.object({
    type: z.literal('verified_link'),
    label: SafeText(100),
    url: SafeHttpsUrlSchema,
  }),
]);

export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const SectionVisibilitySchema = z.object({
  about: z.boolean().default(true),
  experience: z.boolean().default(true),
  selectedWork: z.boolean().default(true),
  expertise: z.boolean().default(true),
  awards: z.boolean().default(true),
  education: z.boolean().default(true),
  credentials: z.boolean().default(true),
  contact: z.boolean().default(true),
});

export const ProfileUpdateSchema = z.object({
  fullName: SafeText(120),
  wordmark: SafeText(60),
  headline: SafeText(160),
  heroEyebrow: SafeText(40),
  heroBio: SafeText(600),
  aboutHeading: SafeText(140),
  aboutParagraphs: z.array(SafeText(2000)).min(1).max(8),
  education: EducationSchema,
  pathwaySummary: PathwaySummarySchema,
  contact: z.object({
    heading: SafeText(140),
    invitation: SafeText(500),
    email: z.string().trim().email(),
    location: SafeText(120),
  }),
  verifiedSocialLinks: z.array(SocialLinkSchema).min(1).max(8),
  seo: SeoSchema,
  sectionVisibility: SectionVisibilitySchema,
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const ExperiencePayloadSchema = z.object({
  id: z.string().uuid().optional(),
  sourceKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/, 'Source key must use uppercase letters, digits, hyphens, or underscores.')
    .optional(),
  organization: SafeText(160),
  role: SafeText(160),
  periodLabel: SafeOptionalText(80),
  isCurrent: z.boolean().default(false),
  isSupplementary: z.boolean().default(false),
  summary: SafeText(2000),
  additionalNote: SafeOptionalText(1000),
  focusAreas: z.array(SafeText(80)).max(20).default([]),
  relatedProjectSlug: SlugSchema.nullable().optional().transform((v) => v || null),
  institutionLogoKey: DynamicLogoRefSchema,
  sortOrder: z.number().int().nonnegative().default(0),
  editorialState: EditorialStateSchema.default('draft'),
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const ProjectDetailPayloadSchema = z.object({
  roleLabel: SafeText(160),
  overview: SafeText(3000),
  problem: SafeText(3000),
  approach: SafeText(3000),
  architectureSummary: SafeText(3000),
  architectureNodes: z.array(SafeText(100)).min(2).max(12),
  contribution: SafeText(3000),
  limitations: SafeText(3000),
  verifiedResults: SafeOptionalText(3000),
  extraBlocks: z.array(ContentBlockSchema).max(20).default([]),
  evidenceLinks: z.array(EvidenceLinkSchema).max(10).default([]),
  relatedInnovationSlug: SlugSchema.nullable().optional().transform((v) => v || null),
  seo: SeoSchema,
  editorialState: EditorialStateSchema.default('draft'),
});

export const ProjectPayloadSchema = z.object({
  id: z.string().uuid().optional(),
  sourceKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/)
    .optional(),
  slug: SlugSchema,
  title: SafeText(120),
  headline: SafeText(200),
  shortDescription: SafeText(400),
  discipline: SafeText(80),
  categoryLabel: SafeText(100),
  ownership: SafeText(120),
  lifecycleLabel: SafeOptionalText(80),
  stack: z.array(SafeText(60)).min(1).max(20),
  repositoryUrl: SafeHttpsUrlSchema.nullable().optional().transform((v) => v || null),
  demoUrl: SafeHttpsUrlSchema.nullable().optional().transform((v) => v || null),
  featuredRank: z.number().int().min(1).max(4).nullable().optional().transform((v) => v ?? null),
  sortOrder: z.number().int().nonnegative().default(0),
  editorialState: EditorialStateSchema.default('draft'),
  slugChangeStrategy: z.enum(['redirect', 'replace']).optional(),
  detail: ProjectDetailPayloadSchema.nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const ExpertisePayloadSchema = z.object({
  id: z.string().uuid().optional(),
  sourceKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/)
    .optional(),
  label: SafeText(100),
  technologies: z.array(SafeText(60)).min(1).max(24),
  skillIcons: z.record(z.string().min(1), DynamicSkillIconRefSchema).default({}),
  evidenceNote: SafeText(300),
  evidenceProjectSlugs: z.array(SlugSchema).max(10).default([]),
  sortOrder: z.number().int().nonnegative().default(0),
  editorialState: EditorialStateSchema.default('draft'),
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const InnovationDetailPayloadSchema = z.object({
  overview: SafeText(3000),
  problemAndApproach: SafeText(3000),
  contribution: SafeText(3000),
  evaluationSummary: SafeOptionalText(3000),
  approvedMetrics: z.array(ApprovedMetricSchema).max(8).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  recognition: SafeText(1000),
  extraBlocks: z.array(ContentBlockSchema).max(16).default([]),
  evidenceLinks: z.array(EvidenceLinkSchema).max(10).default([]),
  seo: SeoSchema,
  editorialState: EditorialStateSchema.default('draft'),
});

export const InnovationPayloadSchema = z.object({
  id: z.string().uuid().optional(),
  sourceKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/)
    .optional(),
  slug: SlugSchema,
  title: SafeText(160),
  subtitle: SafeOptionalText(220),
  category: SafeText(80),
  eventName: SafeText(160),
  dateLabel: SafeText(60),
  organization: SafeText(160),
  role: SafeOptionalText(120),
  teamContext: SafeText(120),
  outcomeLabel: SafeText(160),
  summary: SafeText(1200),
  relatedProjectId: z.string().uuid().nullable().optional().transform((v) => v || null),
  sortOrder: z.number().int().nonnegative().default(0),
  editorialState: EditorialStateSchema.default('draft'),
  slugChangeStrategy: z.enum(['redirect', 'replace']).optional(),
  detail: InnovationDetailPayloadSchema.nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const CredentialPayloadSchema = z.object({
  id: z.string().uuid().optional(),
  sourceKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_-]+$/)
    .optional(),
  groupKey: CredentialGroupSchema,
  title: SafeText(200),
  issuer: SafeText(160),
  credentialType: SafeText(100),
  dateLabel: SafeText(60),
  trainingPeriod: SafeOptionalText(80),
  summary: SafeOptionalText(600),
  pathwayKey: SafeOptionalText(80),
  approvedCredentialId: SafeOptionalText(100),
  verificationUrl: SafeHttpsUrlSchema.nullable().optional().transform((v) => v || null),
  relatedInnovationSlug: SlugSchema.nullable().optional().transform((v) => v || null),
  featuredOnHome: z.boolean().default(false),
  sortOrder: z.number().int().nonnegative().default(0),
  editorialState: EditorialStateSchema.default('draft'),
  expectedVersion: z.number().int().positive().optional(),
  saveMode: z.enum(['draft', 'live']).default('draft'),
});

export const ReorderPayloadSchema = z.object({
  entityType: z.enum(['experience', 'project', 'innovation', 'credential', 'expertise']),
  orderedIds: z.array(z.string().uuid()).min(1).max(100),
});

export const OtpRequestSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
});

export const OtpVerifySchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  token: z
    .string()
    .trim()
    .regex(/^\d{6,8}$/, 'Verification code must be 6 to 8 digits.'),
  next: z.string().optional(),
});

export const AssetAppearancePayloadSchema = z.object({
  autoTrim: z.boolean().default(true),
  opticalScale: z.number().min(0.6).max(1.4).default(1),
  alignX: z.enum(['left', 'center', 'right']).default('left'),
  alignY: z.enum(['top', 'center', 'bottom']).default('center'),
  crop: z
    .object({
      top: z.number().min(0).max(0.45),
      right: z.number().min(0).max(0.45),
      bottom: z.number().min(0).max(0.45),
      left: z.number().min(0).max(0.45),
    })
    .refine((c) => c.top + c.bottom < 0.85 && c.left + c.right < 0.85, 'Crop margins are too large.')
    .nullable()
    .optional(),
  cropRect: z
    .object({
      x: z.number().min(0).max(0.95),
      y: z.number().min(0).max(0.95),
      width: z.number().min(0.05).max(1),
      height: z.number().min(0.05).max(1),
    })
    .refine((r) => r.x + r.width <= 1.005 && r.y + r.height <= 1.005, 'Crop rectangle exceeds image bounds.')
    .nullable()
    .optional(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  flipX: z.boolean().default(false),
  flipY: z.boolean().default(false),
  zoom: z.number().min(0.5).max(4).default(1),
  aspectPreset: z.string().trim().max(24).nullable().optional(),
  mode: z.enum(['photo', 'logo']).optional(),
  linkId: z.string().uuid().nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const AssetUpdateSchema = z.object({
  displayName: SafeOptionalText(120),
  altText: SafeText(300),
  caption: SafeOptionalText(400),
  attributionUrl: SafeHttpsUrlSchema.nullable().optional().transform((v) => v || null),
  category: MediaCategorySchema,
  kind: z.enum(ASSET_KINDS),
  expectedVersion: z.number().int().positive().optional(),
});

export const AssetLinkPayloadSchema = z.object({
  assetId: z.string().uuid(),
  entityType: z.enum(ASSET_ENTITY_TYPES),
  entitySourceKey: z.string().trim().min(1).max(80),
  purpose: z.enum(ASSET_PURPOSES),
  sortOrder: z.number().int().nonnegative().optional(),
});

export const AssetLinkReorderSchema = z.object({
  entityType: z.enum(ASSET_ENTITY_TYPES),
  entitySourceKey: z.string().trim().min(1).max(80),
  orderedLinkIds: z.array(z.string().uuid()).min(1).max(100),
});

export const AssetLinkUpdateRoleSchema = z.object({
  linkId: z.string().uuid(),
  purpose: z.enum(ASSET_PURPOSES),
});

export const PublishTriggerSchema = z.object({
  summary: SafeOptionalText(300),
  draftIds: z.array(z.string().uuid()).optional(),
});

export function generateSourceKey(prefix: string, label: string): string {
  const clean = label
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${clean || 'ITEM'}-${suffix}`;
}

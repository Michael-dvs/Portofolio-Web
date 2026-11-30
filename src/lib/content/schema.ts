import { z } from 'zod';

export const EditorialStateSchema = z.enum([
  'draft',
  'ready_for_review',
  'published',
  'archived',
]);

export const SlugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case');

export const SafeExternalUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => value.startsWith('https://') || value.startsWith('mailto:'),
    'Only https:// and mailto: links are permitted'
  );

export const SafeHttpsUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith('https://'), 'Only https:// URLs are permitted');

export const SeoSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().min(1).max(320),
});

export const SocialLinkSchema = z.object({
  platform: z.enum(['linkedin', 'github', 'email', 'huggingface']),
  label: z.string().min(1).max(40),
  url: SafeExternalUrlSchema,
});

export const EducationSchema = z.object({
  institution: z.string().min(1),
  degree: z.string().min(1),
  period: z.string().min(1),
  gpa: z.string().min(1),
  researchTitle: z.string().min(1),
  researchProjectSlug: SlugSchema.nullable(),
  logoKey: z.string().min(1).nullable().optional(),
});

export const PathwaySummarySchema = z.object({
  pathwayKey: z.string().min(1),
  title: z.string().min(1),
  issuer: z.string().min(1),
  completion: z.string().min(1),
  summary: z.string().min(1),
  logoKey: z.string().min(1).nullable().optional(),
});

export const ContactSchema = z.object({
  heading: z.string().min(1),
  invitation: z.string().min(1),
  email: z.string().email(),
  location: z.string().min(1),
});

export const SectionVisibilitySchema = z
  .object({
    about: z.boolean().default(true),
    experience: z.boolean().default(true),
    selectedWork: z.boolean().default(true),
    expertise: z.boolean().default(true),
    awards: z.boolean().default(true),
    education: z.boolean().default(true),
    credentials: z.boolean().default(true),
    contact: z.boolean().default(true),
  })
  .default({
    about: true,
    experience: true,
    selectedWork: true,
    expertise: true,
    awards: true,
    education: true,
    credentials: true,
    contact: true,
  });

export const ProfileSchema = z.object({
  sourceKey: z.literal('primary'),
  fullName: z.string().min(1),
  wordmark: z.string().min(1),
  headline: z.string().min(1),
  heroEyebrow: z.string().min(1),
  heroBio: z.string().min(1),
  aboutHeading: z.string().min(1),
  aboutParagraphs: z.array(z.string().min(1)).min(1),
  education: EducationSchema,
  pathwaySummary: PathwaySummarySchema,
  contact: ContactSchema,
  verifiedSocialLinks: z.array(SocialLinkSchema).min(1),
  seo: SeoSchema,
  sectionVisibility: SectionVisibilitySchema.optional(),
  editorialState: EditorialStateSchema,
});

export const ExperienceSchema = z.object({
  sourceKey: z.string().min(1),
  organization: z.string().min(1),
  role: z.string().min(1),
  periodLabel: z.string().min(1).nullable(),
  isCurrent: z.boolean().optional(),
  isSupplementary: z.boolean(),
  summary: z.string().min(1),
  additionalNote: z.string().min(1).nullable(),
  focusAreas: z.array(z.string().min(1)),
  relatedProjectSlug: SlugSchema.nullable(),
  institutionLogoKey: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().nonnegative(),
  editorialState: EditorialStateSchema,
});

export const EvidenceLinkSchema = z.object({
  label: z.string().min(1).max(80),
  url: SafeHttpsUrlSchema,
});

export const ProjectDetailSchema = z.object({
  roleLabel: z.string().min(1),
  overview: z.string().min(1),
  problem: z.string().min(1),
  approach: z.string().min(1),
  architectureSummary: z.string().min(1),
  architectureNodes: z.array(z.string().min(1)).min(2).max(12),
  contribution: z.string().min(1),
  limitations: z.string().min(1),
  verifiedResults: z.string().min(1).nullable().optional(),
  extraBlocks: z.array(z.record(z.unknown())).optional(),
  evidenceLinks: z.array(EvidenceLinkSchema),
  relatedInnovationSlug: SlugSchema.nullable(),
  seo: SeoSchema,
  editorialState: EditorialStateSchema,
});

export const ProjectSchema = z.object({
  id: z.string().min(1),
  sourceKey: z.string().min(1),
  slug: SlugSchema,
  title: z.string().min(1),
  headline: z.string().min(1),
  shortDescription: z.string().min(1),
  discipline: z.string().min(1),
  categoryLabel: z.string().min(1),
  ownership: z.string().min(1),
  lifecycleLabel: z.string().min(1).nullable(),
  stack: z.array(z.string().min(1)).min(1),
  repositoryUrl: SafeHttpsUrlSchema.nullable(),
  demoUrl: SafeHttpsUrlSchema.nullable().optional(),
  featuredRank: z.number().int().positive().nullable(),
  sortOrder: z.number().int().nonnegative(),
  editorialState: EditorialStateSchema,
  detail: ProjectDetailSchema.nullable(),
});

export const ApprovedMetricSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  context: z.string().min(1),
});

export const InnovationDetailSchema = z.object({
  overview: z.string().min(1),
  problemAndApproach: z.string().min(1),
  contribution: z.string().min(1),
  evaluationSummary: z.string().min(1).nullable(),
  approvedMetrics: z.array(ApprovedMetricSchema).nullable(),
  recognition: z.string().min(1),
  evidenceLinks: z.array(EvidenceLinkSchema),
  seo: SeoSchema,
  editorialState: EditorialStateSchema,
});

export const InnovationSchema = z.object({
  id: z.string().min(1),
  sourceKey: z.string().min(1),
  slug: SlugSchema,
  title: z.string().min(1),
  subtitle: z.string().min(1).nullable(),
  category: z.string().min(1),
  eventName: z.string().min(1),
  dateLabel: z.string().min(1),
  organization: z.string().min(1),
  role: z.string().min(1).nullable(),
  teamContext: z.string().min(1),
  outcomeLabel: z.string().min(1),
  summary: z.string().min(1),
  relatedProjectSlug: SlugSchema.nullable(),
  sortOrder: z.number().int().nonnegative(),
  editorialState: EditorialStateSchema,
  detail: InnovationDetailSchema.nullable(),
});

export const CredentialGroupSchema = z.enum([
  'honors_awards',
  'university_representation',
  'data_science_training',
  'generative_ai_training',
]);

export const CredentialSchema = z.object({
  sourceKey: z.string().min(1),
  groupKey: CredentialGroupSchema,
  title: z.string().min(1),
  issuer: z.string().min(1),
  credentialType: z.string().min(1),
  dateLabel: z.string().min(1),
  trainingPeriod: z.string().min(1).nullable(),
  summary: z.string().min(1).nullable(),
  pathwayKey: z.string().min(1).nullable(),
  verificationUrl: SafeHttpsUrlSchema.nullable(),
  relatedInnovationSlug: SlugSchema.nullable(),
  featuredOnHome: z.boolean(),
  sortOrder: z.number().int().nonnegative(),
  editorialState: EditorialStateSchema,
  previewAssetKey: z.string().min(1).nullable(),
  pdfAssetKey: z.string().min(1).nullable().optional(),
});

export const ExpertiseGroupSchema = z.object({
  sourceKey: z.string().min(1),
  label: z.string().min(1),
  technologies: z.array(z.string().min(1)).min(1),
  skillIcons: z.record(z.string()).optional(),
  evidenceNote: z.string().min(1),
  evidenceProjectSlugs: z.array(SlugSchema),
  sortOrder: z.number().int().nonnegative(),
  editorialState: EditorialStateSchema,
});

export const AssetAppearanceSchema = z
  .object({
    autoTrim: z.boolean().optional(),
    opticalScale: z.number().min(0.6).max(1.4).optional(),
    alignX: z.enum(['left', 'center', 'right']).optional(),
    alignY: z.enum(['top', 'center', 'bottom']).optional(),
    crop: z
      .object({
        top: z.number().min(0).max(0.45),
        right: z.number().min(0).max(0.45),
        bottom: z.number().min(0).max(0.45),
        left: z.number().min(0).max(0.45),
      })
      .nullable()
      .optional(),
    cropRect: z
      .object({
        x: z.number().min(0).max(0.95),
        y: z.number().min(0).max(0.95),
        width: z.number().min(0.05).max(1),
        height: z.number().min(0.05).max(1),
      })
      .nullable()
      .optional(),
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
    flipX: z.boolean().optional(),
    flipY: z.boolean().optional(),
    zoom: z.number().min(0.5).max(4).optional(),
    aspectPreset: z.string().max(24).nullable().optional(),
    mode: z.enum(['photo', 'logo']).optional(),
    detectedBbox: z
      .object({
        left: z.number(),
        top: z.number(),
        width: z.number(),
        height: z.number(),
        originalWidth: z.number(),
        originalHeight: z.number(),
        trimmed: z.boolean(),
      })
      .nullable()
      .optional(),
  })
  .optional();

export const PublicAssetSchema = z.object({
  sourceKey: z.string().min(1),
  displayName: z.string().min(1).nullable().optional(),
  bucket: z.string().min(1),
  objectPath: z.string().min(1),
  publicUrl: z.string().min(1).nullable().optional(),
  kind: z.enum([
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
  ]),
  mimeType: z.string().min(1),
  altText: z.string().min(1),
  caption: z.string().min(1).nullable().optional(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  normalizedWidth: z.number().int().positive().nullable().optional(),
  normalizedHeight: z.number().int().positive().nullable().optional(),
  appearanceSettings: AssetAppearanceSchema,
  approvalState: z.literal('approved'),
  editorialState: z.literal('published'),
  entityType: z.enum(['profile', 'experience', 'project', 'innovation', 'credential', 'expertise']),
  entitySourceKey: z.string().min(1),
  purpose: z.enum([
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
  ]),
  sortOrder: z.number().int().nonnegative().optional(),
});

export const RegistryAssetSchema = z.object({
  sourceKey: z.string().min(1),
  displayName: z.string().min(1).nullable().optional(),
  category: z.string().min(1),
  kind: z.enum([
    'tech_icon',
    'functional_icon',
    'institution_logo',
    'company_logo',
    'issuer_logo',
    'brand_asset',
  ]),
  mimeType: z.string().min(1),
  altText: z.string().min(1),
  publicUrl: z.string().min(1).nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  normalizedWidth: z.number().int().positive().nullable().optional(),
  normalizedHeight: z.number().int().positive().nullable().optional(),
  appearanceSettings: AssetAppearanceSchema,
});

export const ReleaseSchema = z.object({
  revisionNumber: z.number().int().positive(),
  contentBaseline: z.string().min(1),
  sourceMode: z.enum(['supabase', 'fixture']),
});

export const PublicSiteContentSchema = z
  .object({
    release: ReleaseSchema,
    profile: ProfileSchema,
    experiences: z.array(ExperienceSchema).min(1),
    projects: z.array(ProjectSchema).min(1),
    featuredProjects: z.array(ProjectSchema).min(1).max(4),
    innovations: z.array(InnovationSchema).min(1),
    credentials: z.array(CredentialSchema).min(1),
    expertise: z.array(ExpertiseGroupSchema).min(1),
    assets: z.array(PublicAssetSchema),
    registryAssets: z.array(RegistryAssetSchema).default([]),
    publicCvUrl: z.string().min(1).nullable(),
  })
  .superRefine((data, ctx) => {
    const projectSlugs = new Set<string>();
    for (const project of data.projects) {
      if (project.editorialState !== 'published') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unpublished project leaked into public DTO: ${project.slug}`,
        });
      }
      if (projectSlugs.has(project.slug)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate project slug: ${project.slug}`,
        });
      }
      projectSlugs.add(project.slug);
      if (project.detail && project.detail.editorialState !== 'published') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unpublished project detail leaked into public DTO: ${project.slug}`,
        });
      }
    }

    const innovationSlugs = new Set<string>();
    for (const innovation of data.innovations) {
      if (innovation.editorialState !== 'published') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unpublished innovation leaked into public DTO: ${innovation.slug}`,
        });
      }
      if (innovationSlugs.has(innovation.slug)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate innovation slug: ${innovation.slug}`,
        });
      }
      innovationSlugs.add(innovation.slug);
      if (innovation.detail && innovation.detail.editorialState !== 'published') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unpublished innovation detail leaked into public DTO: ${innovation.slug}`,
        });
      }
    }
  });

export type EditorialState = z.infer<typeof EditorialStateSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type Experience = z.infer<typeof ExperienceSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>;
export type Innovation = z.infer<typeof InnovationSchema>;
export type InnovationDetail = z.infer<typeof InnovationDetailSchema>;
export type Credential = z.infer<typeof CredentialSchema>;
export type CredentialGroupKey = z.infer<typeof CredentialGroupSchema>;
export type ExpertiseGroup = z.infer<typeof ExpertiseGroupSchema>;
export type PublicAsset = z.infer<typeof PublicAssetSchema>;
export type RegistryAsset = z.infer<typeof RegistryAssetSchema>;
export type PublicSiteContent = z.infer<typeof PublicSiteContentSchema>;

import { afterEach, describe, expect, it } from 'vitest';
import { getSanitizedFixtureDataset } from '@/lib/content/fixture';
import {
  assemblePublicSiteContent,
  getSiteContent,
  resetContentCache,
} from '@/lib/content/loader';
import { buildRouteManifest } from '@/lib/content/routes';
import { createBuildSupabaseClient } from '@/lib/supabase/client';

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  resetContentCache();
});

describe('Content & publication gates', () => {
  it('assembles approved public profile and exact headline without forbidden data', () => {
    const content = assemblePublicSiteContent(getSanitizedFixtureDataset(), 'fixture');

    expect(content.profile.wordmark).toBe('Michael-dvs');
    expect(content.profile.headline).toBe('Software Engineering | Applied AI | System Reliability');
    expect(content.profile.education.gpa).toBe('3.87 / 4.00');

    const serialized = JSON.stringify(content);
    expect(serialized).not.toMatch(/KPPS/i);
    expect(serialized).not.toMatch(/open to work|available for hire|seeking opportunities/i);
    expect(serialized).not.toMatch(/instagram\.com/i);
    // Public credential DTO must never carry raw certificate numbers or UUID credential IDs
    for (const cred of content.credentials) {
      const record = cred as Record<string, unknown>;
      expect(record.certificateNumber).toBeUndefined();
      expect(record.credentialId).toBeUndefined();
      expect(JSON.stringify(cred)).not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
      );
      expect(JSON.stringify(cred)).not.toMatch(/\b\d{6}\b/);
    }
    // Uncontextualized CONNEXTS metrics remain suppressed until approved
    expect(serialized).not.toContain('97.91%');
    expect(serialized).not.toContain('2.12 ms');
  });

  it('preserves separate LePKom roles and undated supplementary freelance experience', () => {
    const content = assemblePublicSiteContent(getSanitizedFixtureDataset(), 'fixture');
    const lepkomRoles = content.experiences.filter((e) => e.organization.includes('LePKom'));

    expect(lepkomRoles).toHaveLength(2);
    expect(lepkomRoles.map((r) => [r.role, r.periodLabel])).toEqual([
      ['Course Instructor', 'April 2025 – Present'],
      ['Laboratory Assistant', 'September 2024 – Present'],
    ]);

    const freelance = content.experiences.find((e) => e.isSupplementary);
    expect(freelance).toBeDefined();
    expect(freelance?.periodLabel).toBeNull();
  });

  it('enforces publication gates for SRE and CONNEXTS detail and caps homepage features at 4', () => {
    const content = assemblePublicSiteContent(getSanitizedFixtureDataset(), 'fixture');
    const manifest = buildRouteManifest(content);

    expect(content.featuredProjects.length).toBeLessThanOrEqual(4);
    expect(content.projects.some((p) => p.slug === 'ai-agentic-sre')).toBe(false);
    expect(manifest.projectDetailSlugs).toEqual([
      'windexer',
      'botseri',
      'music-wails',
      'finextract',
    ]);
    expect(manifest.innovationDetailSlugs).toEqual([]);
    expect(manifest.allPublishedPaths).not.toContain('/projects/ai-agentic-sre');
    expect(manifest.allPublishedPaths).not.toContain('/innovation/connexts-ai-network-guard');
    expect(manifest.allPublishedPaths).not.toContain('/notes');

    // BNI experience must not link to unpublished SRE route
    const bni = content.experiences.find((e) => e.sourceKey === 'EXP-BNI');
    expect(bni?.relatedProjectSlug).toBeNull();
  });

  it('keeps exactly 6 Gunadarma + 2 IBM training certificates without counting pathway as a 9th', () => {
    const content = assemblePublicSiteContent(getSanitizedFixtureDataset(), 'fixture');
    const dsCerts = content.credentials.filter((c) => c.groupKey === 'data_science_training');
    const ibmCerts = content.credentials.filter((c) => c.groupKey === 'generative_ai_training');

    expect(dsCerts).toHaveLength(6);
    expect(ibmCerts).toHaveLength(2);
    expect(content.profile.pathwaySummary.completion).toBe('6 semesters completed');
  });

  it('blocks fixture mode in production builds unless explicitly overridden', async () => {
    process.env.CONTENT_SOURCE = 'fixture';
    process.env.NODE_ENV = 'production';
    delete process.env.VITEST;
    delete process.env.ALLOW_FIXTURE_BUILD;

    await expect(getSiteContent()).rejects.toThrow(/Fixture mode is blocked in production builds/i);
  });

  it('rejects mismatched Supabase project ref or missing build credentials', () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    expect(() => createBuildSupabaseClient()).toThrow(/Missing SUPABASE_URL/);

    process.env.SUPABASE_URL = 'https://wrongprojectref12345.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    expect(() => createBuildSupabaseClient()).toThrow(/does not match expected project ref/);
  });
});

/**
 * Normalizes legacy Revision 1 phrasing into direct, specific engineering copy
 * per owner-approved copywriting refinements, without mutating facts or claims.
 * Keeps output consistent whether built from fixture mode or Revision 1 Supabase rows.
 */
const HEADING_REFINEMENTS: Record<string, string> = {
  'Engineering with purpose.': 'About me',
  "Let's build something meaningful.": 'Get in touch',
};

const PROJECT_HEADLINE_REFINEMENTS: Record<string, string> = {
  'A desktop music experience.': 'A desktop music player built with Go and React.',
};

export function refineSectionHeading(heading: string): string {
  return HEADING_REFINEMENTS[heading] ?? heading;
}

export function refineProjectHeadline(headline: string): string {
  return PROJECT_HEADLINE_REFINEMENTS[headline] ?? headline;
}

/**
 * Replaces decorative em-dash separators in display titles with crisp punctuation
 * while keeping official names (such as "CONNEXTS AI – Network Guard") intact.
 */
export function normalizeDisplayPunctuation(text: string): string {
  return text
    .replace(/\s+—\s+/g, ', ')
    .replace(/—/g, ', ');
}

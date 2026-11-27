export interface PageMetaInput {
  title: string;
  description: string;
  pathname: string;
  noindex?: boolean;
}

export interface ResolvedPageMeta {
  title: string;
  description: string;
  canonicalUrl: string | null;
  noindex: boolean;
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const cleaned = pathname.replace(/\/+$/, '');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function buildPageMeta(input: PageMetaInput): ResolvedPageMeta {
  const rawSiteUrl = process.env.SITE_URL?.trim();
  const normalizedPath = normalizePathname(input.pathname);
  let canonicalUrl: string | null = null;

  if (rawSiteUrl && !input.noindex) {
    const base = rawSiteUrl.replace(/\/+$/, '');
    canonicalUrl = normalizedPath === '/' ? `${base}/` : `${base}${normalizedPath}`;
  }

  return {
    title: input.title,
    description: input.description,
    canonicalUrl,
    noindex: Boolean(input.noindex),
  };
}

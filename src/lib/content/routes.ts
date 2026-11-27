import type { PublicSiteContent } from './schema';

export interface RouteManifest {
  staticRoutes: string[];
  projectDetailSlugs: string[];
  innovationDetailSlugs: string[];
  allPublishedPaths: string[];
}

export function buildRouteManifest(content: PublicSiteContent): RouteManifest {
  const staticRoutes = ['/', '/projects', '/innovation', '/credentials'];

  const projectDetailSlugs = content.projects
    .filter((project) => project.editorialState === 'published' && project.detail !== null)
    .map((project) => project.slug);

  const innovationDetailSlugs = content.innovations
    .filter((innovation) => innovation.editorialState === 'published' && innovation.detail !== null)
    .map((innovation) => innovation.slug);

  const allPublishedPaths = [
    ...staticRoutes,
    ...projectDetailSlugs.map((slug) => `/projects/${slug}`),
    ...innovationDetailSlugs.map((slug) => `/innovation/${slug}`),
  ];

  // Guarantee zero duplicate canonical paths
  const uniquePaths = new Set(allPublishedPaths);
  if (uniquePaths.size !== allPublishedPaths.length) {
    throw new Error('Duplicate canonical route detected in RouteManifest.');
  }

  return {
    staticRoutes,
    projectDetailSlugs,
    innovationDetailSlugs,
    allPublishedPaths,
  };
}

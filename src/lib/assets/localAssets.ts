import type { ImageMetadata } from 'astro';
import portraitMichael from '@/assets/portrait-michael.png';
import windexerAnalysis from '@/assets/projects/windexer-analysis.png';
import musicWailsUi from '@/assets/projects/music-wails-ui.png';
import finextractUi from '@/assets/projects/finextract-ui.png';

const LOCAL_ASSET_MAP: Record<string, ImageMetadata> = {
  'A-PORTRAIT': portraitMichael,
  'A-WIN-HERO': windexerAnalysis,
  'A-MUS-HERO': musicWailsUi,
  'A-FIN-HERO': finextractUi,
};

export function getLocalImageAsset(sourceKey: string): ImageMetadata | null {
  return LOCAL_ASSET_MAP[sourceKey] ?? null;
}

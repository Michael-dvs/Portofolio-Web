import type { ImageMetadata } from 'astro';
import portraitMichael from '@/assets/portrait-michael.png';
import windexerAnalysis from '@/assets/projects/windexer-analysis.png';
import musicWailsUi from '@/assets/projects/music-wails-ui.png';
import finextractUi from '@/assets/projects/finextract-ui.png';
import lepkomLabSession from '@/assets/experience/lepkom-lab-session.jpg';
import lepkomMentoring from '@/assets/experience/lepkom-mentoring.jpg';
import gunadarmaEmblem from '@/assets/brands/gunadarma-emblem.png';

const LOCAL_ASSET_MAP: Record<string, ImageMetadata> = {
  'A-PORTRAIT': portraitMichael,
  'A-WIN-HERO': windexerAnalysis,
  'A-MUS-HERO': musicWailsUi,
  'A-FIN-HERO': finextractUi,
  'A-EXP-LEPKOM-LAB': lepkomLabSession,
  'A-EXP-LEPKOM-MENTOR': lepkomMentoring,
  'A-BRAND-GUNADARMA': gunadarmaEmblem,
};

export function getLocalImageAsset(sourceKey: string): ImageMetadata | null {
  return LOCAL_ASSET_MAP[sourceKey] ?? null;
}

export interface AuthenticPhotoItem {
  sourceKey: string;
  image: ImageMetadata;
  alt: string;
  caption: string;
  role: 'primary' | 'supporting';
}

/**
 * Authentic LePKom laboratory and mentoring photographs sourced from the owner's
 * public Supabase Storage bucket (`images`) and optimized locally at build time.
 */
export const LEPKOM_AUTHENTIC_PHOTOS: AuthenticPhotoItem[] = [
  {
    sourceKey: 'A-EXP-LEPKOM-LAB',
    image: lepkomLabSession,
    alt: 'Michael Aristyo Rahadiyan seated in front with course participants in the LePKom Universitas Gunadarma computer laboratory during a Go programming session',
    caption: 'Go programming course cohort in the LePKom informatics laboratory.',
    role: 'primary',
  },
  {
    sourceKey: 'A-EXP-LEPKOM-MENTOR',
    image: lepkomMentoring,
    alt: 'Michael Aristyo Rahadiyan wearing a LePKom Universitas Gunadarma lanyard guiding a student at a workstation during a laboratory session',
    caption: 'Hands-on debugging and workstation mentoring during lab practice.',
    role: 'supporting',
  },
];

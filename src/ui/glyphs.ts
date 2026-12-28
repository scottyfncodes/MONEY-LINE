import type { PostKind, UnitKind } from '../sim/frontier/types';

/** Line glyphs on a 24-unit square, shared by the panels (SVG) and the map marks (canvas). */
export const GLYPH: Record<UnitKind | PostKind | 'guard' | 'valley', string> = {
  scout: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.4a2.6 2.6 0 1 0 .01 0z',
  marshal: 'M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.3L12 16.8l-5.6 3.3 1.4-6.3L3 9.5l6.4-.6z',
  gatling: 'M3 9h13M3 12h13M3 15h13M16 6.5v11M19.5 9v6M7 15l-2 5M11 15l2 5',
  powder: 'M8 9.5h8V21H8zM8 13h8M8 17.5h8M12 9.5V7c0-2.5 3.5-1 3.5-4',
  gang: 'M4.5 9C8 4.5 16 4.5 19.5 9M12 5.8V21',
  outlaw: 'M4 9c5 2 11 2 16 0-.8 6-3.8 9.6-8 12-4.2-2.4-7.2-6-8-12zM8.4 5.4h.02M15.6 5.4h.02',
  tower: 'M8 21l2-11M16 21l-2-11M7 10h10M8.5 10V6.4h7V10M6.5 6.4L12 3l5.5 3.4M9 16h6',
  blockhouse: 'M6 21v-9h12v9M4 12h16V7.4H4zM7.5 9.7H10M14 9.7h2.5M5 7.4L12 3l7 4.4',
  camp: 'M3 20L12 5l9 15zM12 5V3M9.4 20l2.6-5.4 2.6 5.4',
  guard: 'M12 3l7 2.4v5.8c0 4.9-2.9 8-7 9.8-4.1-1.8-7-4.9-7-9.8V5.4zM12 7.6l1.2 2.6 2.8.3-2.1 1.9.6 2.8-2.5-1.5-2.5 1.5.6-2.8L8 10.5l2.8-.3z',
  valley: 'M5 21.5V3.5M5 4.5h13.5L15.8 9l2.7 4.5H5',
};

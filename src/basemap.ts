// The map behind our lines: three looks. Pure choices only; the page does the switching.
export type BasemapId = 'dark' | 'light' | 'city';

export interface Basemap {
  id: BasemapId;
  url: string;
  light: boolean; // a light map: the page adjusts a few colours
  icon: string;
}

const STYLES = 'https://tiles.openfreemap.org/styles';

/** In the order the button cycles. All are OpenFreeMap styles (no key needed). */
export const BASEMAPS: Basemap[] = [
  { id: 'dark', url: `${STYLES}/dark`, light: false, icon: '☾' },
  { id: 'light', url: `${STYLES}/positron`, light: true, icon: '☀' },
  { id: 'city', url: `${STYLES}/liberty`, light: true, icon: '▦' }, // with 3D buildings
];

export const BASEMAP_KEY = 'shinkansen.basemap';

export const basemapOf = (id: BasemapId): Basemap => BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0]!;

/** A saved value, or the dark map when there is none or it is not one of ours. */
export function parseBasemap(v: string | null | undefined): BasemapId {
  return BASEMAPS.find((b) => b.id === v)?.id ?? 'dark';
}

export function nextBasemap(id: BasemapId): BasemapId {
  const i = BASEMAPS.findIndex((b) => b.id === id);
  return BASEMAPS[(i + 1) % BASEMAPS.length]!.id;
}

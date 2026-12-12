// A stylised 3D Shinkansen built from stacked extruded footprints (MapLibre fill-extrusion).
// It is a scale model, not an official design: nose shape, proportions and paint are approximations.
import { pointAtDistance } from './network/geo';
import type { LineIndex } from './position';
import { placeAt } from './structure';
import type { Livery } from './types';

export const CARS = 16;
export const CAR_LENGTH_M = 25;
export const CAR_WIDTH_M = 3.4;
export const TRAIN_LENGTH_M = CARS * CAR_LENGTH_M; // 400 m
const M_PER_DEG_LAT = 111_320;

/**
 * The 3D model is only drawn from this zoom up (the train is then ~50 px long at true length). Below it
 * the train would be a thin streak, so only the moving dot is shown.
 */
export const MODEL_ZOOM = 14;
/** Minimum on-screen width of the model, so it is a readable shape rather than a hairline. */
export const TARGET_WIDTH_PX = 7;

export const isModelVisible = (zoom: number): boolean => zoom >= MODEL_ZOOM;

export const WINDOW_COLOR = '#0d1320';
export const UNDERFRAME_COLOR = '#2a3140';

/** Horizontal bands from the rails up, as fractions of the real 3.6 m height. */
const BANDS = [
  { id: 'underframe', from: 0, to: 0.5 },
  { id: 'lower', from: 0.5, to: 1.4 },
  { id: 'stripe', from: 1.4, to: 1.8 },
  { id: 'window', from: 1.8, to: 2.6 },
  { id: 'upper', from: 2.6, to: 3.6 },
] as const;

export function metersPerPixel(zoom: number, lat: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/**
 * Enlargement of the cross-section (width and height). A real train is ~3.4 m wide, only a few pixels
 * even at street level, so the cross-section is stretched to at least TARGET_WIDTH_PX on screen. Length is
 * always true to scale. 1 means true size.
 */
export function crossScale(zoom: number, lat: number, targetPx = TARGET_WIDTH_PX): number {
  return Math.max(1, (targetPx * metersPerPixel(zoom, lat)) / CAR_WIDTH_M);
}

type Nose = 'front' | 'rear' | 'none';

/** Closed ring for one car centred on (lng, lat), heading `bearing`, with an optionally tapered end. */
export function carPolygon(lng: number, lat: number, bearing: number, len: number, wid: number, nose: Nose): [number, number][] {
  const rad = (bearing * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fy = Math.cos(rad);
  const rx = fy;
  const ry = -fx;
  const mPerDegLng = M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  const at = (f: number, r: number): [number, number] => [
    lng + (fx * f + rx * r) / mPerDegLng,
    lat + (fy * f + ry * r) / M_PER_DEG_LAT,
  ];

  const hl = len / 2;
  const hw = wid / 2;
  const taper = len * 0.55; // how far back the nose starts narrowing
  const tip = hw * 0.35; // half-width at the very tip
  // Walk the outline clockwise starting at the rear-left corner.
  const pts: [number, number][] = [];
  if (nose === 'rear') pts.push(at(-hl, -tip), at(-hl + taper, -hw));
  else pts.push(at(-hl, -hw));
  if (nose === 'front') pts.push(at(hl - taper, -hw), at(hl, -tip), at(hl, tip), at(hl - taper, hw));
  else pts.push(at(hl, -hw), at(hl, hw));
  if (nose === 'rear') pts.push(at(-hl + taper, hw), at(-hl, tip));
  else pts.push(at(-hl, hw));
  pts.push([...pts[0]!] as [number, number]);
  return pts;
}

export interface TrainFeatureProps {
  color: string;
  base: number;
  height: number;
  /** This car is inside a tunnel: it is drawn faint, not as if it stood on the ground. */
  under: boolean;
}

/**
 * The whole train as extruded polygons. `dist` is the position of the train's centre along the line
 * and `sign` is +1 when it travels towards increasing distance, -1 otherwise. `scale` stretches the length (1 = true
 * length), `across` (default: same as scale) the width and height. Each car is placed on the
 * track separately, so the train bends round curves instead of being one straight slab.
 */
export function buildTrainModel(
  idx: LineIndex,
  dist: number,
  sign: 1 | -1,
  scale: number,
  livery: Livery,
  cars = CARS,
  across = scale,
): GeoJSON.FeatureCollection<GeoJSON.Polygon, TrainFeatureProps> {
  const colors: Record<(typeof BANDS)[number]['id'], string> = {
    underframe: UNDERFRAME_COLOR,
    lower: livery.lower,
    stripe: livery.stripe,
    window: WINDOW_COLOR,
    upper: livery.upper,
  };
  const pitch = CAR_LENGTH_M * scale;
  const features: GeoJSON.Feature<GeoJSON.Polygon, TrainFeatureProps>[] = [];

  for (let i = 0; i < cars; i++) {
    const centre = dist + sign * ((cars - 1) / 2 - i) * pitch;
    const p = pointAtDistance(idx.line.path, idx.cum, centre);
    const heading = sign > 0 ? p.bearing : (p.bearing + 180) % 360;
    const under = placeAt(idx.line, centre) === 'tunnel';
    const nose: Nose = cars === 1 ? 'none' : i === 0 ? 'front' : i === cars - 1 ? 'rear' : 'none';
    const ring = carPolygon(p.lng, p.lat, heading, (CAR_LENGTH_M - 1) * scale, CAR_WIDTH_M * across, nose);
    for (const b of BANDS) {
      features.push({
        type: 'Feature',
        properties: { color: colors[b.id], base: b.from * across, height: b.to * across, under },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Sign of travel along the line's distance axis: 'down' trains go towards increasing distance. */
export const signOf = (dir: 'down' | 'up'): 1 | -1 => (dir === 'down' ? 1 : -1);

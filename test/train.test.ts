import { describe, expect, it } from 'vitest';
import { haversine } from '../src/network/geo';
import { indexLine } from '../src/position';
import {
  CAR_LENGTH_M, CARS, MODEL_ZOOM, TARGET_WIDTH_PX, TRAIN_LENGTH_M, UNDERFRAME_COLOR, WINDOW_COLOR,
  buildTrainModel, carPolygon, crossScale, isModelVisible, metersPerPixel, signOf,
} from '../src/train';
import { fixtureLine } from './fixtures';

const idx = indexLine(fixtureLine());
const livery = idx.line.livery;
const mid = idx.line.length / 2;

const ringLengthM = (r: [number, number][]) => Math.max(...r.map((p) => haversine(p, r[0]!)));
const centroid = (r: [number, number][]) => {
  const pts = r.slice(0, -1);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] as [number, number];
};

describe('constants', () => {
  it('describes a 16-car, 400 m train', () => {
    expect(CARS).toBe(16);
    expect(TRAIN_LENGTH_M).toBe(CARS * CAR_LENGTH_M);
    expect(TRAIN_LENGTH_M).toBe(400);
  });
});

describe('metersPerPixel', () => {
  it('halves for every zoom level', () => {
    expect(metersPerPixel(10, 35) / metersPerPixel(11, 35)).toBeCloseTo(2, 6);
  });
  it('is about 156 543 m/px at zoom 0 on the equator and shrinks towards the poles', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03, 1);
    expect(metersPerPixel(0, 60)).toBeCloseTo(78271.5, 0);
  });
});

describe('isModelVisible', () => {
  it('shows the 3D model only from MODEL_ZOOM upwards (further out it is just the dot)', () => {
    expect(isModelVisible(MODEL_ZOOM - 0.01)).toBe(false);
    expect(isModelVisible(MODEL_ZOOM)).toBe(true);
    expect(isModelVisible(MODEL_ZOOM + 3)).toBe(true);
    expect(isModelVisible(5)).toBe(false);
  });
  it('switches on where the true-length train is still a readable size on screen', () => {
    const px = TRAIN_LENGTH_M / metersPerPixel(MODEL_ZOOM, 35);
    expect(px).toBeGreaterThan(40); // not a speck
  });
});

describe('crossScale', () => {
  it('is never below true size', () => {
    for (const z of [4, 8, 12, 16, 19, 22]) expect(crossScale(z, 35)).toBeGreaterThanOrEqual(1);
  });
  it('is exactly true size once the train is wide enough on screen anyway', () => {
    expect(crossScale(22, 35)).toBe(1);
  });
  it('makes the train at least TARGET_WIDTH_PX wide on screen wherever the model is shown', () => {
    for (const z of [MODEL_ZOOM, 15, 16]) {
      const widthPx = (3.4 * crossScale(z, 35)) / metersPerPixel(z, 35);
      expect(widthPx).toBeGreaterThanOrEqual(TARGET_WIDTH_PX - 0.01);
    }
  });
  it('is not a snake where the model first appears (the zoom the camera flies to on selection)', () => {
    for (const z of [MODEL_ZOOM, MODEL_ZOOM + 0.6]) {
      expect(TRAIN_LENGTH_M / (3.4 * crossScale(z, 35))).toBeLessThan(12);
    }
  });
  it('approaches true proportions as you zoom in further', () => {
    const ratio = (z: number) => TRAIN_LENGTH_M / (3.4 * crossScale(z, 35));
    expect(ratio(16)).toBeGreaterThan(ratio(15));
    expect(ratio(15)).toBeGreaterThan(ratio(MODEL_ZOOM));
  });
  it('honours a custom target width', () => {
    expect(crossScale(15, 35, 14)).toBeCloseTo(crossScale(15, 35, 7) * 2, 6);
  });
});

describe('carPolygon', () => {
  it('is a closed ring', () => {
    for (const nose of ['none', 'front', 'rear'] as const) {
      const r = carPolygon(139, 35, 90, 24, 3.4, nose);
      expect(r[0]).toEqual(r[r.length - 1]);
    }
  });
  it('is a rectangle (4 corners) with no nose and has more corners when tapered', () => {
    expect(carPolygon(139, 35, 0, 24, 3.4, 'none')).toHaveLength(5);
    expect(carPolygon(139, 35, 0, 24, 3.4, 'front')).toHaveLength(7);
    expect(carPolygon(139, 35, 0, 24, 3.4, 'rear')).toHaveLength(7);
  });
  it('has the requested length along its heading (east) and width across it', () => {
    const r = carPolygon(139, 35, 90, 24, 3.4, 'none');
    const xs = r.map((p) => p[0]);
    const ys = r.map((p) => p[1]);
    const lenM = (Math.max(...xs) - Math.min(...xs)) * 111320 * Math.cos((35 * Math.PI) / 180);
    const widM = (Math.max(...ys) - Math.min(...ys)) * 111320;
    expect(lenM).toBeCloseTo(24, 1);
    expect(widM).toBeCloseTo(3.4, 1);
  });
  it('rotates with the heading', () => {
    const north = carPolygon(139, 35, 0, 24, 3.4, 'none');
    const lat = north.map((p) => p[1]);
    expect((Math.max(...lat) - Math.min(...lat)) * 111320).toBeCloseTo(24, 1);
  });
  it('tapers towards the front: the leading edge is narrower than the trailing edge', () => {
    const r = carPolygon(139, 35, 90, 24, 3.4, 'front'); // heading east: front is the east side
    const east = r.filter((p) => p[0] > 139 + 0.5 * (11 / 111320 / Math.cos((35 * Math.PI) / 180)) * 2);
    const west = r.filter((p) => p[0] < 139);
    const span = (pts: [number, number][]) => Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]));
    expect(span(east)).toBeLessThan(span(west));
  });
  it('tapers the other end for a rear nose', () => {
    const r = carPolygon(139, 35, 90, 24, 3.4, 'rear');
    const east = r.filter((p) => p[0] > 139);
    const west = r.filter((p) => p[0] < 139);
    const span = (pts: [number, number][]) => Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]));
    expect(span(west)).toBeLessThan(span(east));
  });
  it('is centred on the given point', () => {
    const [cx, cy] = centroid(carPolygon(139, 35, 37, 24, 3.4, 'none'));
    expect(cx).toBeCloseTo(139, 7);
    expect(cy).toBeCloseTo(35, 7);
  });
});

describe('buildTrainModel', () => {
  const model = buildTrainModel(idx, mid, 1, 1, livery);

  it('builds five stacked bands for each of the 16 cars', () => {
    expect(model.features).toHaveLength(CARS * 5);
  });
  it('supports a custom number of cars (including a single one)', () => {
    expect(buildTrainModel(idx, mid, 1, 1, livery, 4).features).toHaveLength(20);
    expect(buildTrainModel(idx, mid, 1, 1, livery, 1).features).toHaveLength(5);
  });
  it('uses the line paint scheme and dark window / underframe colours', () => {
    const colors = new Set(model.features.map((f) => f.properties.color));
    expect(colors).toEqual(new Set([UNDERFRAME_COLOR, livery.lower, livery.stripe, WINDOW_COLOR, livery.upper]));
  });
  it('stacks the bands without gaps or overlaps from the rails up to the roof height', () => {
    const car = model.features.slice(0, 5).map((f) => f.properties);
    expect(car[0]!.base).toBe(0);
    for (let i = 1; i < car.length; i++) expect(car[i]!.base).toBeCloseTo(car[i - 1]!.height, 9);
    expect(car[car.length - 1]!.height).toBeCloseTo(3.6, 9); // a real Shinkansen is about 3.6 m tall
  });
  it('scales width and height with the cross-section factor, independently of the length', () => {
    const slim = buildTrainModel(idx, mid, 1, 1, livery, 2, 1);
    const chunky = buildTrainModel(idx, mid, 1, 1, livery, 2, 12);
    expect(chunky.features[4]!.properties.height).toBeCloseTo(slim.features[4]!.properties.height * 12, 9);
    const widthOf = (m: typeof slim) => {
      const r = m.features[0]!.geometry.coordinates[0] as unknown as [number, number][];
      return Math.max(...r.map((p) => p[1])) - Math.min(...r.map((p) => p[1]));
    };
    const lenOf = (m: typeof slim) => {
      const r = m.features[0]!.geometry.coordinates[0] as unknown as [number, number][];
      return Math.max(...r.map((p) => p[0])) - Math.min(...r.map((p) => p[0]));
    };
    expect(widthOf(chunky) / widthOf(slim)).toBeCloseTo(12, 0); // heading is not exactly east, so allow ~0.5
    expect(lenOf(chunky) / lenOf(slim)).toBeCloseTo(1, 1); // unchanged (within the heading-angle effect)
  });
  it('scales heights with the model scale', () => {
    const big = buildTrainModel(idx, mid, 1, 10, livery, 2);
    expect(big.features[4]!.properties.height).toBeCloseTo(36, 9);
  });
  it('makes only the end cars pointed', () => {
    const ringSizes = (m: typeof model) => m.features.filter((_, i) => i % 5 === 0).map((f) => f.geometry.coordinates[0]!.length);
    const sizes = ringSizes(model);
    expect(sizes[0]).toBe(7);
    expect(sizes[CARS - 1]).toBe(7);
    expect(sizes.slice(1, -1).every((n) => n === 5)).toBe(true);
  });
  it('gives a one-car train a plain shape', () => {
    expect(buildTrainModel(idx, mid, 1, 1, livery, 1).features[0]!.geometry.coordinates[0]).toHaveLength(5);
  });
  it('is about 400 m long and centred on the requested distance', () => {
    const centres = model.features.filter((_, i) => i % 5 === 0).map((f) => centroid(f.geometry.coordinates[0] as unknown as [number, number][]));
    const lengthM = haversine(centres[0]!, centres[CARS - 1]!) + CAR_LENGTH_M;
    expect(lengthM).toBeCloseTo(TRAIN_LENGTH_M, -1);
    const midLng = (centres[0]![0] + centres[CARS - 1]![0]) / 2;
    expect(midLng).toBeGreaterThan(139.49);
    expect(midLng).toBeLessThan(139.51);
  });
  it('puts the front car ahead in the direction of travel', () => {
    const down = buildTrainModel(idx, mid, 1, 1, livery);
    const up = buildTrainModel(idx, mid, -1, 1, livery);
    const lead = (m: typeof down) => centroid(m.features[0]!.geometry.coordinates[0] as unknown as [number, number][])[0];
    expect(lead(down)).toBeGreaterThan(139.5); // heading east
    expect(lead(up)).toBeLessThan(139.5); // heading west
  });
  it('points the nose the way the train is going', () => {
    const lng = (m: typeof model, car: number) => centroid(m.features[car * 5]!.geometry.coordinates[0] as unknown as [number, number][])[0];
    const up = buildTrainModel(idx, mid, -1, 1, livery);
    expect(lng(up, 0)).toBeLessThan(lng(up, CARS - 1));
  });
  it('lies on the track', () => {
    for (const f of model.features) for (const p of f.geometry.coordinates[0]!) expect(Math.abs(p[1]! - 35)).toBeLessThan(0.0001);
  });
  it('follows a bend instead of being a straight slab', () => {
    const bent = indexLine({
      ...fixtureLine(),
      path: [[139, 35], [139.01, 35], [139.01, 35.01]],
      stations: [
        { name: 'A', lng: 139, lat: 35, dist: 0 },
        { name: 'B', lng: 139.01, lat: 35.01, dist: haversine([139, 35], [139.01, 35]) + haversine([139.01, 35], [139.01, 35.01]) },
      ],
    });
    const corner = haversine([139, 35], [139.01, 35]);
    const m = buildTrainModel(bent, corner, 1, 1, livery, 16);
    const heading = (i: number) => {
      const r = m.features[i * 5]!.geometry.coordinates[0]!;
      return Math.atan2(r[1]![1]! - r[0]![1]!, r[1]![0]! - r[0]![0]!);
    };
    expect(Math.abs(heading(0) - heading(CARS - 1))).toBeGreaterThan(0.3);
  });
  it('does not break at the very ends of the line', () => {
    expect(buildTrainModel(idx, 0, 1, 1, livery).features).toHaveLength(CARS * 5);
    expect(buildTrainModel(idx, idx.line.length, -1, 1, livery).features).toHaveLength(CARS * 5);
  });
  it('uses at most one footprint size per car (all bands of a car share its ring)', () => {
    const r0 = model.features[0]!.geometry.coordinates[0];
    for (let b = 1; b < 5; b++) expect(model.features[b]!.geometry.coordinates[0]).toEqual(r0);
    expect(ringLengthM(r0 as unknown as [number, number][])).toBeGreaterThan(20);
  });
});

describe('signOf', () => {
  it('maps down trains to increasing distance and up trains to decreasing', () => {
    expect(signOf('down')).toBe(1);
    expect(signOf('up')).toBe(-1);
  });
});

describe('buildTrainModel: tunnels', () => {
  const tunnelIdx = indexLine({ ...fixtureLine(), tunnels: [[0, fixtureLine().length]] });
  it('marks every part of the train that is inside a tunnel (and none that is not)', () => {
    expect(buildTrainModel(tunnelIdx, tunnelIdx.line.length / 2, 1, 1, livery).features.every((f) => f.properties.under)).toBe(true);
    expect(buildTrainModel(idx, mid, 1, 1, livery).features.some((f) => f.properties.under)).toBe(false);
  });
  it('a train half out of a tunnel has some cars under and some not', () => {
    const half = indexLine({ ...fixtureLine(), tunnels: [[0, mid]] });
    const flags = new Set(buildTrainModel(half, mid, 1, 1, livery).features.map((f) => f.properties.under));
    expect(flags).toEqual(new Set([true, false]));
  });
});

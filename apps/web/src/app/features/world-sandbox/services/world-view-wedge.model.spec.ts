import { describe, expect, it } from 'vitest';
import { createViewWedge, isRectInView } from './world-view-wedge.model';

const square = (cx: number, cz: number, half = 5) => ({
  minX: cx - half,
  minZ: cz - half,
  maxX: cx + half,
  maxZ: cz + half,
});

describe('world view wedge', () => {
  const lookingNorth = createViewWedge({
    position: { x: 0, z: 0 },
    forward: { x: 0, y: -0.2, z: 1 },
    fovRad: Math.PI / 3,
    aspect: 16 / 9,
  });

  it('sees what is ahead and ignores what is behind the camera', () => {
    expect(isRectInView(lookingNorth, square(0, 200))).toBe(true);
    expect(isRectInView(lookingNorth, square(0, -200))).toBe(false);
    expect(isRectInView(lookingNorth, square(200, 0))).toBe(false);
  });

  it('always sees the ground right around the camera', () => {
    expect(isRectInView(lookingNorth, square(0, -12))).toBe(true);
  });

  it('sees a wide tile whose corners are all outside the fan', () => {
    const wide = { minX: -2000, minZ: 100, maxX: 2000, maxZ: 300 };
    expect(isRectInView(lookingNorth, wide)).toBe(true);
  });

  it('counts everything as visible when the camera looks almost straight down', () => {
    const down = createViewWedge({
      position: { x: 0, z: 0 },
      forward: { x: 0, y: -1, z: 0.1 },
      fovRad: Math.PI / 3,
      aspect: 1,
    });
    expect(down.allAround).toBe(true);
    expect(down.zoomFactor).toBe(1);
    expect(isRectInView(down, square(0, -500))).toBe(true);
  });

  it('narrows the angular margin proportionally when optical zoom is active', () => {
    const base = createViewWedge({
      position: { x: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      fovRad: Math.PI / 4,
      aspect: 16 / 9,
    });
    const zoomed = createViewWedge({
      position: { x: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      fovRad: 2 * Math.atan(Math.tan(Math.PI / 8) / 4),
      aspect: 16 / 9,
      zoomFactor: 4,
    });
    expect(base.zoomFactor).toBe(1);
    expect(zoomed.zoomFactor).toBe(4);
    expect(zoomed.halfRad).toBeLessThan(base.halfRad);
    expect(isRectInView(zoomed, square(0, 800))).toBe(true);
    expect(isRectInView(base, square(550, 800))).toBe(true);
    expect(isRectInView(zoomed, square(550, 800))).toBe(false);
  });
});

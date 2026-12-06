import { describe, expect, it } from 'vitest';
import {
  HEX_DIRECTION_COUNT,
  hexAt,
  hexCenter,
  hexColumnSpacing,
  hexCorner,
  hexNeighbor,
  wrapIndex,
} from './world-hex-grid';

const RADIUS = 2.5;

describe('world-hex-grid (grade hexagonal)', () => {
  it('finds the hex of its own center, including negative indices', () => {
    for (const [col, row] of [
      [0, 0],
      [3, 1],
      [-4, -3],
      [17, 22],
      [-1, 5],
    ] as const) {
      const center = hexCenter(RADIUS, col, row);
      expect(hexAt(RADIUS, center.x, center.z)).toEqual({ col, row });
    }
  });

  it('places every neighbor one column spacing away', () => {
    for (const origin of [
      { col: 4, row: 2 },
      { col: 4, row: 3 },
    ]) {
      const center = hexCenter(RADIUS, origin.col, origin.row);
      for (let direction = 0; direction < HEX_DIRECTION_COUNT; direction += 1) {
        const neighbor = hexNeighbor(origin, direction);
        const other = hexCenter(RADIUS, neighbor.col, neighbor.row);
        expect(Math.hypot(other.x - center.x, other.z - center.z)).toBeCloseTo(
          hexColumnSpacing(RADIUS),
          6,
        );
        const angle = Math.atan2(other.z - center.z, other.x - center.x);
        const expected = (Math.PI / 3) * direction;
        expect(Math.cos(angle - expected)).toBeCloseTo(1, 6);
      }
    }
  });

  it('puts corners on the circumscribed circle and wraps indices', () => {
    const corner = hexCorner(RADIUS, { x: 0, z: 0 }, 0);
    expect(Math.hypot(corner.x, corner.z)).toBeCloseTo(RADIUS, 6);
    expect(wrapIndex(-1, 16)).toBe(15);
    expect(wrapIndex(33, 16)).toBe(1);
  });
});

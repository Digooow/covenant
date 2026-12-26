import { describe, expect, it } from 'vitest';
import {
  WORLD_HYDROLOGY,
  computeHydrologyGrid,
  sampleLakeAt,
  sampleRiverAt,
  verifyAllLandDrainsToWater,
} from './world-hydrology';
import {
  HYDROLOGY_CODEC,
  computeHydrologyChecksum,
  decodeHydrologyBinary,
  encodeHydrologyBinary,
} from './world-hydrology-codec';

function buildFixtureGrid(periodic = false, originX = -128, originZ = 64) {
  const width = 14;
  const height = 12;
  const heights = new Float64Array(width * height);
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      let h = -2;
      if (x >= 1 && x <= width - 2 && z >= 1 && z <= height - 2) {
        const ridge = x <= 4 ? 46 - x * 2 : 12 - (x - 5) * 1.1;
        const valley = Math.abs(z - 6) * 1.6;
        const distBasin = Math.hypot(x - 7, z - 4);
        const raw = ridge + valley;
        h = distBasin < 1.8 ? Math.max(4, raw - (1.8 - distBasin) * 5.5) : Math.max(2, raw);
      }
      heights[z * width + x] = h;
    }
  }
  return computeHydrologyGrid({
    width,
    height,
    cellSizeM: WORLD_HYDROLOGY.GRID_STEP_M,
    heights,
    seaLevelM: 0,
    riverThreshold: 3,
    periodic,
    originX,
    originZ,
  });
}

describe('world-hydrology-codec (MEL-45 binary codec COVH v1)', () => {
  it('round-trips hydrology grid losslessly with matching queries and features', () => {
    const original = buildFixtureGrid(false, -160, 96);
    const encoded = encodeHydrologyBinary(original);
    const decoded = decodeHydrologyBinary(encoded);

    expect(encoded.subarray(0, 4)).toEqual(new Uint8Array([0x43, 0x4f, 0x56, 0x48]));
    expect(decoded.width).toBe(original.width);
    expect(decoded.height).toBe(original.height);
    expect(decoded.cellSizeM).toBe(original.cellSizeM);
    expect(decoded.periodic).toBe(original.periodic);
    expect(decoded.originX).toBe(original.originX);
    expect(decoded.originZ).toBe(original.originZ);
    expect(decoded.seaLevelM).toBe(original.seaLevelM);
    expect(decoded.riverThreshold).toBe(original.riverThreshold);
    expect(decoded.originalHeights).toEqual(original.originalHeights);
    expect(decoded.filledHeights).toEqual(original.filledHeights);
    expect(decoded.flowTo).toEqual(original.flowTo);
    expect(decoded.accumulation).toEqual(original.accumulation);
    expect(decoded.lakeLevelM).toEqual(original.lakeLevelM);
    expect(decoded.rivers).toEqual(original.rivers);
    expect(decoded.springs).toEqual(original.springs);
    expect(decoded.waterfalls).toEqual(original.waterfalls);
    expect(decoded.lakes).toEqual(original.lakes);
    expect(verifyAllLandDrainsToWater(decoded)).toBe(verifyAllLandDrainsToWater(original));
    expect(original.rivers.length).toBeGreaterThan(0);

    for (let z = 0; z < original.height; z += 1) {
      for (let x = 0; x < original.width; x += 1) {
        const wx = original.originX + (x + 0.5) * original.cellSizeM;
        const wz = original.originZ + (z + 0.5) * original.cellSizeM;
        expect(sampleRiverAt(decoded, wx, wz)).toEqual(sampleRiverAt(original, wx, wz));
        expect(sampleLakeAt(decoded, wx, wz)).toEqual(sampleLakeAt(original, wx, wz));
      }
    }
  });

  it('preserves periodic flag and rejects single bit flips in header or payload', () => {
    const encoded = encodeHydrologyBinary(buildFixtureGrid(true, 0, 0));
    const decoded = decodeHydrologyBinary(encoded);
    expect(decoded.periodic).toBe(true);
    expect(computeHydrologyChecksum(encoded)).toBe(
      new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(
        HYDROLOGY_CODEC.CHECKSUM_OFFSET,
        true,
      ),
    );

    const flippedPayload = encoded.slice();
    flippedPayload[flippedPayload.length - 1] = (flippedPayload.at(-1) ?? 0) ^ 0x01;
    expect(() => decodeHydrologyBinary(flippedPayload)).toThrow(RangeError);

    const flippedHeader = encoded.slice();
    flippedHeader[6] = (flippedHeader[6] ?? 0) ^ 0x01;
    expect(() => decodeHydrologyBinary(flippedHeader)).toThrow(RangeError);
  });

  it('rejects bad magic, unsupported version, truncation, trailing bytes, and bad inputs', () => {
    const valid = encodeHydrologyBinary(buildFixtureGrid(false, 0, 0));

    const badMagic = valid.slice();
    badMagic[0] = 0x58;
    expect(() => decodeHydrologyBinary(badMagic)).toThrow(RangeError);

    const badVersion = valid.slice();
    new DataView(badVersion.buffer).setUint16(4, 2, true);
    expect(() => decodeHydrologyBinary(badVersion)).toThrow(RangeError);

    expect(() => decodeHydrologyBinary(valid.subarray(0, 12))).toThrow(RangeError);
    expect(() => decodeHydrologyBinary(valid.subarray(0, valid.length - 4))).toThrow(RangeError);

    const trailing = new Uint8Array(valid.length + 1);
    trailing.set(valid);
    expect(() => decodeHydrologyBinary(trailing)).toThrow(RangeError);

    const brokenGrid = { ...buildFixtureGrid(false, 0, 0), riverThreshold: 0 };
    expect(() => encodeHydrologyBinary(brokenGrid)).toThrow(RangeError);

    const mismatched = { ...buildFixtureGrid(false, 0, 0), flowTo: new Int32Array(2) };
    expect(() => encodeHydrologyBinary(mismatched)).toThrow(RangeError);
  });
});

import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';

/**
 * LUTs GPU-first de ruído periódico (WebGL2 + WebGPU GLSL ES 1.0 seguro, zero `hash3` em ALU):
 * - Volume 3D `64³` empacotado em atlas 2D `512×512` RGBA8 (`8×8` fatias, `1 MiB` VRAM) para
 *   nuvens volumétricas: `R` ruído 3D base (`P=8`), `G` fBm 4 oitavas (`P=8..48`), `B` billow
 *   (`P=16`) e `A` detalhe fino/fray (`P=24`). A fatia `63` repete a `0` em todos os eixos para
 *   interpolação bilinear com `CLAMP_ADDRESSMODE` sem vazamento entre fatias.
 * - Textura 2D `256×256` RGBA8 (`256 KiB` VRAM, `WRAP_ADDRESSMODE`) para terreno e cloud decks:
 *   `R` grade aleatória periódica (lookup C1 via UV Hermite em 1 fetch), `G` fBm 4 oitavas,
 *   `B` billow periódico (`2` oitavas) e `A` detalhe periódico (`P=32`).
 */
export const CLOUD_VOLUME_LUT = {
  SLICE: 64,
  SLICES_PER_ROW: 8,
  ATLAS_SIZE: 512,
  PERIOD_BASE: 8,
  PERIOD_BILLOW: 16,
  PERIOD_FRAY: 24,
} as const;

export const PERIODIC_NOISE_2D = {
  SIZE: 256,
  FBM_PERIOD: 16,
  DETAIL_PERIOD: 32,
} as const;

let cachedVolumeBytes: Uint8Array | null = null;
let cached2DBytes: Uint8Array | null = null;

function hashInt(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374_761_393) ^
    Math.imul(y, 668_265_263) ^
    Math.imul(z, 2_147_483_647) ^
    Math.imul(seed, 1_597_334_677);
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 255)));
}

function periodicGrid3D(period: number, seed: number): Float32Array {
  const grid = new Float32Array(period * period * period);
  for (let z = 0; z < period; z += 1) {
    for (let y = 0; y < period; y += 1) {
      const row = (z * period + y) * period;
      for (let x = 0; x < period; x += 1) {
        grid[row + x] = hashInt(x, y, z, seed);
      }
    }
  }
  return grid;
}

function sampleGrid3D(grid: Float32Array, period: number, u: number, v: number, w: number): number {
  const fx = u * period;
  const fy = v * period;
  const fz = w * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const z0 = Math.floor(fz);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const tz = smooth(fz - z0);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const iz0 = ((z0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const iz1 = (iz0 + 1) % period;
  const p2 = period * period;
  const c000 = grid[iz0 * p2 + iy0 * period + ix0] ?? 0;
  const c100 = grid[iz0 * p2 + iy0 * period + ix1] ?? 0;
  const c010 = grid[iz0 * p2 + iy1 * period + ix0] ?? 0;
  const c110 = grid[iz0 * p2 + iy1 * period + ix1] ?? 0;
  const c001 = grid[iz1 * p2 + iy0 * period + ix0] ?? 0;
  const c101 = grid[iz1 * p2 + iy0 * period + ix1] ?? 0;
  const c011 = grid[iz1 * p2 + iy1 * period + ix0] ?? 0;
  const c111 = grid[iz1 * p2 + iy1 * period + ix1] ?? 0;
  const x00 = lerp(c000, c100, tx);
  const x10 = lerp(c010, c110, tx);
  const x01 = lerp(c001, c101, tx);
  const x11 = lerp(c011, c111, tx);
  return lerp(lerp(x00, x10, ty), lerp(x01, x11, ty), tz);
}

/** Gera (uma vez por aba) o atlas 2D `512×512` que empacota o volume periódico `64³`. */
export function buildCloudVolumeLutBytes(): Uint8Array {
  if (cachedVolumeBytes) return cachedVolumeBytes;
  const { SLICE, SLICES_PER_ROW, ATLAS_SIZE, PERIOD_BASE, PERIOD_BILLOW, PERIOD_FRAY } =
    CLOUD_VOLUME_LUT;
  const out = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const g8 = periodicGrid3D(PERIOD_BASE, 11);
  const g16 = periodicGrid3D(PERIOD_BILLOW, 29);
  const g24 = periodicGrid3D(PERIOD_FRAY, 47);
  const g32 = periodicGrid3D(32, 71);
  const invSpan = 1 / (SLICE - 1);
  for (let z = 0; z < SLICE; z += 1) {
    const w = z * invSpan;
    const tileX = (z % SLICES_PER_ROW) * SLICE;
    const tileY = Math.floor(z / SLICES_PER_ROW) * SLICE;
    for (let y = 0; y < SLICE; y += 1) {
      const v = y * invSpan;
      const rowOffset = ((tileY + y) * ATLAS_SIZE + tileX) * 4;
      for (let x = 0; x < SLICE; x += 1) {
        const u = x * invSpan;
        const n8 = sampleGrid3D(g8, PERIOD_BASE, u, v, w);
        const n16 = sampleGrid3D(g16, PERIOD_BILLOW, u, v, w);
        const n24 = sampleGrid3D(g24, PERIOD_FRAY, u, v, w);
        const n32 = sampleGrid3D(g32, 32, u, v, w);
        // Normalizado pelo peso total das 4 oitavas (0.55 + 0.275 + 0.1375 + 0.06875 = 1.03125).
        const fbm = (0.55 * n8 + 0.275 * n16 + 0.1375 * n24 + 0.06875 * n32) / 1.03125;
        const billow = 1 - Math.abs(2 * n16 - 1);
        const idx = rowOffset + x * 4;
        out[idx] = clampByte(n8);
        out[idx + 1] = clampByte(fbm);
        out[idx + 2] = clampByte(billow);
        out[idx + 3] = clampByte(n24);
      }
    }
  }
  cachedVolumeBytes = out;
  return out;
}

function periodicGrid2D(period: number, seed: number): Float32Array {
  const grid = new Float32Array(period * period);
  for (let y = 0; y < period; y += 1) {
    const row = y * period;
    for (let x = 0; x < period; x += 1) {
      grid[row + x] = hashInt(x, y, 0, seed);
    }
  }
  return grid;
}

function sampleGrid2D(grid: Float32Array, period: number, u: number, v: number): number {
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const c00 = grid[iy0 * period + ix0] ?? 0;
  const c10 = grid[iy0 * period + ix1] ?? 0;
  const c01 = grid[iy1 * period + ix0] ?? 0;
  const c11 = grid[iy1 * period + ix1] ?? 0;
  return lerp(lerp(c00, c10, tx), lerp(c01, c11, tx), ty);
}

/** Gera (uma vez por aba) a tabela 2D periódica `256×256` RGBA8 para terreno e cloud decks. */
export function buildPeriodicNoise2DLutBytes(): Uint8Array {
  if (cached2DBytes) return cached2DBytes;
  const { SIZE, FBM_PERIOD, DETAIL_PERIOD } = PERIODIC_NOISE_2D;
  const out = new Uint8Array(SIZE * SIZE * 4);
  const g16 = periodicGrid2D(FBM_PERIOD, 101);
  const g32 = periodicGrid2D(DETAIL_PERIOD, 131);
  const g64 = periodicGrid2D(64, 157);
  const g128 = periodicGrid2D(128, 193);
  const invSize = 1 / SIZE;
  for (let y = 0; y < SIZE; y += 1) {
    const v = y * invSize;
    const rowOffset = y * SIZE * 4;
    for (let x = 0; x < SIZE; x += 1) {
      const u = x * invSize;
      const n16 = sampleGrid2D(g16, FBM_PERIOD, u, v);
      const n32 = sampleGrid2D(g32, DETAIL_PERIOD, u, v);
      const n64 = sampleGrid2D(g64, 64, u, v);
      const n128 = sampleGrid2D(g128, 128, u, v);
      const fbm = (0.5 * n16 + 0.25 * n32 + 0.125 * n64 + 0.0625 * n128) / 0.9375;
      const billow =
        (0.5 * Math.abs(2 * n16 - 1) +
          0.25 * Math.abs(2 * n32 - 1) +
          0.125 * Math.abs(2 * n64 - 1)) /
        0.875;
      const idx = rowOffset + x * 4;
      out[idx] = clampByte(hashInt(x, y, 0, 211));
      out[idx + 1] = clampByte(fbm);
      out[idx + 2] = clampByte(billow);
      out[idx + 3] = clampByte(n32);
    }
  }
  cached2DBytes = out;
  return out;
}

export function createCloudVolumeNoiseLut(scene: Scene): RawTexture {
  const bytes = buildCloudVolumeLutBytes();
  const texture = RawTexture.CreateRGBATexture(
    bytes,
    CLOUD_VOLUME_LUT.ATLAS_SIZE,
    CLOUD_VOLUME_LUT.ATLAS_SIZE,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Engine.TEXTURETYPE_UNSIGNED_BYTE,
  );
  texture.name = 'world-cloud-volume-lut';
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

export function createPeriodicNoise2DLut(scene: Scene): RawTexture {
  const bytes = buildPeriodicNoise2DLutBytes();
  const texture = RawTexture.CreateRGBATexture(
    bytes,
    PERIODIC_NOISE_2D.SIZE,
    PERIODIC_NOISE_2D.SIZE,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Engine.TEXTURETYPE_UNSIGNED_BYTE,
  );
  texture.name = 'world-periodic-noise-2d-lut';
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  return texture;
}

/**
 * Helper GLSL ES 1.0 para amostrar o atlas 3D `512×512` (`8×8` fatias `64³`).
 * Custa 2 fetches bilineares em hardware + 1 `mix` no lugar de dezenas de `hash3` por passo.
 */
export const CLOUD_VOLUME_LUT_GLSL = [
  'uniform sampler2D cloudNoiseLut;',
  'vec4 sampleCloudLut(vec3 p) {',
  '  vec3 f = fract(p);',
  '  float zScaled = f.z * 63.0;',
  '  float z0 = floor(zScaled);',
  '  float z1 = z0 + 1.0;',
  '  vec2 uvInTile = (vec2(0.5) + f.xy * 63.0) * (1.0 / 64.0);',
  '  vec2 tile0 = vec2(mod(z0, 8.0), floor(z0 * 0.125));',
  '  vec2 tile1 = vec2(mod(z1, 8.0), floor(z1 * 0.125));',
  '  vec4 a = texture2D(cloudNoiseLut, (tile0 + uvInTile) * 0.125);',
  '  vec4 b = texture2D(cloudNoiseLut, (tile1 + uvInTile) * 0.125);',
  '  return mix(a, b, zScaled - z0);',
  '}',
].join('\n');

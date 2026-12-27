import type { Scene } from '@babylonjs/core/scene';
import { type WorldPerfSnapshot, roundPerf } from '../../../core/engine-ports/world-perf.port';

const BYTES_PER_MIB = 1024 * 1024;
const MIPMAP_FACTOR = 1.33;

const FORMATS_8_BPP = new Set([
  36492, // BC7_RGBA_UNORM
  36493, // BC7_RGBA_SRGB
  37808, // ASTC_4x4_RGBA
  37840, // ASTC_4x4_SRGB8_ALPHA8
  37496, // ETC2_RGBA8
  37497, // ETC2_SRGB8_ALPHA8
  33779, // BC3_RGBA
  35919, // SRGB BC3_RGBA
  33778, // BC2_RGBA
  35918, // SRGB BC2_RGBA
]);

const FORMATS_4_BPP = new Set([
  33776, // BC1_RGB
  33777, // BC1_RGBA
  35916, // SRGB BC1_RGB
  35917, // SRGB BC1_RGBA
  37492, // ETC2_RGB8
  37493, // ETC2_SRGB8
  36196, // ETC1_RGB
]);

export function bytesPerTexelForFormat(format: number | undefined, hasMipmaps: boolean): number {
  const mip = hasMipmaps ? MIPMAP_FACTOR : 1;
  if (format !== undefined && FORMATS_8_BPP.has(format)) return 1 * mip;
  if (format !== undefined && FORMATS_4_BPP.has(format)) return 0.5 * mip;
  if (format === 6 || format === 1) return 1 * mip; // RED / LUMINANCE
  return 4 * mip;
}

function bufferKey(buffer: unknown): object | null {
  return buffer && typeof buffer === 'object' ? buffer : null;
}

function estimateMeshGeometryBytes(scene: Scene): number {
  let geoBytes = 0;
  const counted = new Set<object>();
  for (const mesh of scene.meshes) {
    const thinCount =
      'thinInstanceCount' in mesh && typeof mesh.thinInstanceCount === 'number'
        ? mesh.thinInstanceCount
        : 0;
    if (thinCount > 0) geoBytes += thinCount * 80;
    const geom =
      'geometry' in mesh
        ? (
            mesh as {
              geometry?: {
                getVertexBuffers?: () => Record<
                  string,
                  { getIsInstanced?: () => boolean; getWrapperBuffer?: () => unknown }
                >;
                getIndexBuffer?: () => unknown;
              };
            }
          ).geometry
        : undefined;
    const posBuf = bufferKey(geom?.getVertexBuffers?.()['position']?.getWrapperBuffer?.());
    const idxBuf = bufferKey(geom?.getIndexBuffer?.());
    const key = posBuf ?? idxBuf;
    if (key) {
      if (counted.has(key)) continue;
      counted.add(key);
    }
    geoBytes += mesh.getTotalVertices() * 48 + mesh.getTotalIndices() * 4;
  }
  return geoBytes;
}

export function readPerfMemorySnapshot(scene: Scene): WorldPerfSnapshot['memory'] {
  let texBytes = 0;
  for (const tex of scene.textures) {
    const { width, height } = tex.getSize();
    const internal = tex.getInternalTexture() as
      | (ReturnType<typeof tex.getInternalTexture> & {
          readonly mipLevelCount?: number;
          readonly _extension?: string;
        })
      | null;
    const hasMipmaps =
      internal?.generateMipMaps !== false ||
      (internal?.mipLevelCount ?? 1) > 1 ||
      internal?._extension === '.ktx2';
    const bpt = bytesPerTexelForFormat(internal?.format, hasMipmaps);
    texBytes += width * height * Math.max(1, internal?.depth ?? 1) * bpt;
  }
  const geoBytes = estimateMeshGeometryBytes(scene);
  const mem = (
    globalThis.performance as Performance & {
      readonly memory?: { readonly usedJSHeapSize: number; readonly jsHeapSizeLimit: number };
    }
  ).memory;
  return {
    jsHeapUsedMb: mem ? roundPerf(mem.usedJSHeapSize / BYTES_PER_MIB, 1) : null,
    jsHeapLimitMb: mem ? roundPerf(mem.jsHeapSizeLimit / BYTES_PER_MIB, 1) : null,
    estTexturesMb: roundPerf(texBytes / BYTES_PER_MIB, 1),
    estGeometryMb: roundPerf(geoBytes / BYTES_PER_MIB, 1),
    sceneObjects: scene.meshes.length,
  };
}

/** Janela deslizante de durações em ms para médias do último segundo no PerfHUD. */
export class RollingMsWindow {
  private readonly samples: { readonly atMs: number; readonly valueMs: number }[] = [];
  private head = 0;
  private sumMs = 0;

  constructor(private readonly windowMs = 1_000) {}

  push(valueMs: number, nowMs = performance.now()): void {
    const clean = Number.isFinite(valueMs) && valueMs >= 0 ? valueMs : 0;
    this.samples.push({ atMs: nowMs, valueMs: clean });
    this.sumMs += clean;
    this.prune(nowMs);
  }

  average(nowMs = performance.now()): number {
    this.prune(nowMs);
    const count = this.samples.length - this.head;
    if (count <= 0) return 0;
    return this.sumMs / count;
  }

  reset(): void {
    this.samples.length = 0;
    this.head = 0;
    this.sumMs = 0;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    while (this.head < this.samples.length) {
      const oldest = this.samples[this.head];
      if (!oldest || oldest.atMs >= cutoff) break;
      this.sumMs -= oldest.valueMs;
      this.head += 1;
    }
    if (this.head === 0) return;
    if (this.head >= this.samples.length) {
      this.reset();
    } else if (this.head >= 64 && this.head * 2 >= this.samples.length) {
      this.samples.splice(0, this.head);
      this.head = 0;
    }
  }
}

/** Mede apenas o passo Havok (`insertFirst = true` roda antes do game loop no `onAfterPhysicsObservable`). */
export function attachPurePhysicsTimer(
  scene: Scene,
  physicsWindow: RollingMsWindow,
): (() => void) | null {
  if (!scene.onBeforePhysicsObservable || !scene.onAfterPhysicsObservable) return null;
  let startMs: number | null = null;
  const before = scene.onBeforePhysicsObservable.add(() => {
    startMs = performance.now();
  });
  const after = scene.onAfterPhysicsObservable.add(
    () => {
      if (startMs === null) return;
      const now = performance.now();
      physicsWindow.push(now - startMs, now);
      startMs = null;
    },
    undefined,
    true,
  );
  return () => {
    scene.onBeforePhysicsObservable.remove(before);
    scene.onAfterPhysicsObservable.remove(after);
    startMs = null;
  };
}

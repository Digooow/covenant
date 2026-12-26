import type { Scene } from '@babylonjs/core/scene';
import { type WorldPerfSnapshot, roundPerf } from '../../../core/engine-ports/world-perf.port';

const BYTES_PER_MIB = 1024 * 1024;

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
    texBytes += width * height * Math.max(1, tex.getInternalTexture()?.depth ?? 1) * 5.32;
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

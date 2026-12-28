import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { curvatureDropAt } from '../services/world-curvature.model';
import { type GpuModelSpec, levelRangeFor } from './gpu-level.model';
import type { GpuPage, ScaleSpan } from './gpu-page.store';

/** De onde se olha neste quadro. */
export interface GpuViewpoint {
  readonly planes: readonly Plane[];
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  readonly pxPerMeter: number;
}

interface Reach {
  nearest: number;
  farthest: number;
}

/** O maior objeto do mundo: a copa passa da caixa dos pés da página. */
const TALLEST_M = 45;
/** O alcance do miúdo conta do herói; a câmera pode estar a esta distância dele. */
const HERO_GAP_M = 250;

function pageOnScreen(page: GpuPage, y: number, reach: number, planes: readonly Plane[]): boolean {
  return planes.every(
    ({ normal, d }) =>
      normal.x * page.centerX + normal.y * y + normal.z * page.centerZ + d > -reach,
  );
}

function reachByModel(pages: Iterable<GpuPage>, view: GpuViewpoint): Map<number, Reach> {
  const byModel = new Map<number, Reach>();
  for (const page of pages) {
    const flat = Math.hypot(page.centerX - view.eyeX, page.centerZ - view.eyeZ);
    const reach = page.radius + TALLEST_M;
    // A queda da curva muda dentro da página: a folga cobre a ponta mais longe.
    const y = page.centerY - curvatureDropAt(flat);
    const slack = curvatureDropAt(flat + reach) - curvatureDropAt(flat);
    if (!pageOnScreen(page, y, reach + slack, view.planes)) continue;
    const distance = Math.hypot(flat, y - view.eyeY);
    const nearest = Math.max(0, distance - reach - slack);
    const farthest = distance + reach + slack;
    for (const model of page.models) {
      const known = byModel.get(model);
      if (!known) {
        byModel.set(model, { nearest, farthest });
        continue;
      }
      known.nearest = Math.min(known.nearest, nearest);
      known.farthest = Math.max(known.farthest, farthest);
    }
  }
  return byModel;
}

/**
 * Quais malhas podem ter cópias neste quadro, com folga: a placa decide de verdade, isto só evita
 * mandar desenhar malha que com certeza está vazia. `wanted` tem 1 por malha.
 */
export function markWantedSlots(
  wanted: Uint8Array,
  models: readonly GpuModelSpec[],
  pages: Iterable<GpuPage>,
  scales: ReadonlyMap<number, ScaleSpan>,
  view: GpuViewpoint,
): void {
  wanted.fill(0);
  // Fora da tela também pode haver sombra caindo dentro dela.
  for (const { shadowSlot } of models) if (shadowSlot !== null) wanted[shadowSlot] = 1;
  for (const [model, { nearest, farthest }] of reachByModel(pages, view)) {
    const spec = models[model];
    const span = scales.get(model);
    if (!spec || !span || nearest > spec.maxDistanceM + HERO_GAP_M) continue;
    const [first, last] = levelRangeFor(spec, span, view.pxPerMeter, nearest, farthest);
    for (let level = first; level <= last; level += 1) {
      const slot = spec.levels[level]?.slot;
      if (slot !== undefined) wanted[slot] = 1;
    }
  }
}

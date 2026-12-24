import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { natureCatalogFor, type NatureKit } from './world-nature-kit.util';
import {
  type SceneryFootprint,
  measureRockFootprint,
  measureTrunkFootprint,
} from './world-scenery-footprint.model';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

export type FootprintLookup = (placement: SceneryPlacement) => SceneryFootprint | undefined;

type FootprintShape = 'trunk' | 'rock';

/** Tipos de cenário que bloqueiam e como a pegada de cada um é medida. */
export const SOLID_SCENERY_SHAPES: Readonly<Partial<Record<SceneryKind, FootprintShape>>> = {
  tree: 'trunk',
  pine: 'trunk',
  deadTree: 'trunk',
  cactus: 'trunk',
  rock: 'rock',
  boulder: 'rock',
};

const MEASURED = new WeakMap<Mesh, SceneryFootprint | null>();

function measureTemplate(mesh: Mesh, shape: FootprintShape): SceneryFootprint | null {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const indices = mesh.getIndices();
  if (!positions || !indices || indices.length < 3) return null;
  return shape === 'trunk'
    ? measureTrunkFootprint(positions, indices)
    : measureRockFootprint(positions, indices);
}

/** Pegada do modelo, medida uma vez por template (a malha de pé que vai para a tela). */
export function footprintOfTemplate(mesh: Mesh, shape: FootprintShape): SceneryFootprint | null {
  const cached = MEASURED.get(mesh);
  if (cached !== undefined) return cached;
  const measured = measureTemplate(mesh, shape);
  MEASURED.set(mesh, measured);
  return measured;
}

/**
 * Mesmo sorteio da tela (`variant % modelos`) no catálogo de perto, que é o que
 * aparece nos pedaços com colisor em volta do herói.
 */
function templateFor(kit: NatureKit, placement: SceneryPlacement): Mesh | undefined {
  const models = natureCatalogFor(kit, 'perto')[placement.kind];
  if (models.length === 0) return undefined;
  return models[placement.variant % models.length];
}

export function footprintLookupFor(kit: NatureKit | null): FootprintLookup {
  if (!kit) return () => undefined;
  return (placement) => {
    const shape = SOLID_SCENERY_SHAPES[placement.kind];
    const template = shape ? templateFor(kit, placement) : undefined;
    if (!shape || !template) return undefined;
    return footprintOfTemplate(template, shape) ?? undefined;
  };
}

/** Mede todos os modelos sólidos de uma vez, enquanto o carregamento ainda está na frente. */
export function prepareSceneryFootprints(kit: NatureKit): number {
  const catalog = natureCatalogFor(kit, 'perto');
  let measured = 0;
  for (const [kind, shape] of Object.entries(SOLID_SCENERY_SHAPES)) {
    for (const template of catalog[kind as SceneryKind]) {
      if (shape && footprintOfTemplate(template, shape)) measured += 1;
    }
  }
  return measured;
}

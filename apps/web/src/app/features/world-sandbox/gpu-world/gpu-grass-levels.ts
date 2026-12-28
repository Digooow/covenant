import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { GrassRing, LayerKit, LayerName } from '../services/world-grass-rings.view';
import { grassOptionsOf } from '../services/world-grass-variant.util';
import { createGrassMaterial } from '../services/world-grass.material';
import type { GpuModelSpec } from './gpu-level.model';
import { CLUMP_GRASS_SHADER } from './gpu-grass.shader';

/**
 * Versões da grama pelo tamanho do tufo na tela. De longe as lâminas se cobrem várias vezes: menos
 * lâminas, mais largas na mesma medida, pintam os mesmos pixels com um quarto dos triângulos.
 */
const GRASS_LEVELS = {
  FULL_MIN_PX: 22,
  HALF_MIN_PX: 8,
  /** Lâminas por triângulo guardado: uma a cada duas, depois uma a cada quatro. */
  HALF_STEP: 2,
  FEW_STEP: 4,
  /** Folga da esfera do tufo: vento e lâminas inclinadas. */
  PAD_M: 0.25,
} as const;

/** Vértices de uma lâmina com um e com dois trechos (`bladeClumpGeometry`). */
const SHORT_BLADE = 3;
const LONG_BLADE = 5;

export interface GrassSlot {
  readonly kit: LayerKit;
  readonly band: number;
}

export interface GrassCatalog {
  readonly models: readonly GpuModelSpec[];
  readonly slots: readonly GrassSlot[];
  /** Tipo de um tufo; nas flores de perto cada espécie tem a malha dela. */
  readonly kindOf: (ring: GrassRing, layer: LayerName, species: number) => number;
  /** Camadas que a placa desenha neste anel (os raios de luz seguem no lote de sempre). */
  readonly layersOf: (ring: GrassRing) => readonly LayerName[];
}

/** Só a touceira inteira: as versões de longe dos setores vêm depois dela, no mesmo buffer. */
export function wholeClump({ data, bladeLods }: Pick<LayerKit, 'data' | 'bladeLods'>): VertexData {
  if (!bladeLods) return data;
  const indices = Array.from(data.indices ?? []).slice(0, bladeLods.full.count);
  const vertices = indices.reduce((last, index) => Math.max(last, index), -1) + 1;
  const first = (values: ArrayLike<number> | null, size: number): number[] =>
    Array.from(values ?? []).slice(0, vertices * size);
  return Object.assign(new VertexData(), {
    positions: first(data.positions, 3),
    normals: first(data.normals, 3),
    uvs: first(data.uvs, 2),
    uvs2: first(data.uvs2, 2),
    indices,
  });
}

/** Uma lâmina a cada `step`, com a base e a ponta, alargada em volta do próprio eixo. */
export function thinBlades(data: VertexData, step: number): VertexData {
  const { positions, normals, uvs, uvs2, indices } = data;
  if (!positions || !normals || !uvs || !uvs2 || !indices) return data;
  const vertices = positions.length / 3;
  const perBlade = vertices === indices.length ? SHORT_BLADE : LONG_BLADE;
  const out = {
    positions: [] as number[],
    normals: [] as number[],
    uvs: [] as number[],
    uvs2: [] as number[],
  };
  for (let first = 0; first < vertices; first += perBlade * step) {
    for (const vertex of [first, first + 1, first + perBlade - 1]) {
      const [px = 0, pz = 0] = [uvs2[vertex * 2], uvs2[vertex * 2 + 1]];
      const [x = 0, y = 0, z = 0] = positions.slice(vertex * 3, vertex * 3 + 3);
      out.positions.push(px + (x - px) * step, y, pz + (z - pz) * step);
      out.normals.push(...normals.slice(vertex * 3, vertex * 3 + 3));
      out.uvs.push(...uvs.slice(vertex * 2, vertex * 2 + 2));
      out.uvs2.push(px, pz);
    }
  }
  const thin = new VertexData();
  Object.assign(thin, out, {
    indices: Array.from({ length: out.positions.length / 3 }, (_, i) => i),
  });
  return thin;
}

function shapeOf(data: VertexData): Pick<GpuModelSpec, 'heightM' | 'centerY' | 'radius'> {
  let height = 0.05;
  let reach = 0;
  const positions = data.positions ?? [];
  for (let at = 0; at < positions.length; at += 3) {
    height = Math.max(height, positions[at + 1] ?? 0);
    reach = Math.max(reach, Math.hypot(positions[at] ?? 0, positions[at + 2] ?? 0));
  }
  return {
    heightM: height,
    centerY: height / 2,
    radius: Math.hypot(reach, height / 2) + GRASS_LEVELS.PAD_M,
  };
}

class GrassCatalogBuilder {
  readonly models: GpuModelSpec[] = [];
  readonly slots: GrassSlot[] = [];
  readonly kinds = new Map<string, number>();

  constructor(private readonly scene: Scene) {}

  addKind(key: string, kit: LayerKit, layer: LayerName): void {
    const steps = layer === 'grass' ? [1, GRASS_LEVELS.HALF_STEP, GRASS_LEVELS.FEW_STEP] : [1];
    const minPx = [GRASS_LEVELS.FULL_MIN_PX, GRASS_LEVELS.HALF_MIN_PX];
    const whole = { ...kit, data: wholeClump(kit) };
    this.kinds.set(key, this.models.length);
    this.models.push({
      levels: steps.map((step, index) => ({
        slot: this.addSlot(whole, step, index),
        minPx: index === steps.length - 1 ? 0 : (minPx[index] ?? 0),
      })),
      shadowSlot: null,
      ...shapeOf(whole.data),
      maxDistanceM: Number.POSITIVE_INFINITY,
      minPx: 0,
    });
  }

  private addSlot(kit: LayerKit, step: number, band: number): number {
    const options = grassOptionsOf(kit.material);
    if (!options) throw new Error(`Camada de grama sem opções: ${kit.material.name}.`);
    const { bladeWidthM } = options;
    const material = createGrassMaterial(
      this.scene,
      {
        ...options,
        name: `${options.name}-placa-${step}`,
        // Meio-termo: lâmina bem longe cobre a mesma área, e a do meio não vira uma tábua.
        ...(bladeWidthM === undefined ? {} : { bladeWidthM: bladeWidthM * Math.sqrt(step) }),
      },
      CLUMP_GRASS_SHADER,
    );
    this.slots.push({
      kit: { ...kit, data: step > 1 ? thinBlades(kit.data, step) : kit.data, material },
      band,
    });
    return this.slots.length - 1;
  }
}

const isGpuLayer = (kit: LayerKit): boolean => grassOptionsOf(kit.material) !== undefined;

/** Tipos e malhas da grama e das flores de todos os anéis, com a mesma cor e o mesmo vento. */
export function buildGrassCatalog(scene: Scene, rings: readonly GrassRing[]): GrassCatalog {
  const builder = new GrassCatalogBuilder(scene);
  const layers = new Map<GrassRing, LayerName[]>();
  for (const ring of rings) {
    const named = Object.entries(ring.kits).filter(([, kit]) => isGpuLayer(kit)) as [
      LayerName,
      LayerKit,
    ][];
    for (const [layer, kit] of named) builder.addKind(`${ring.name}:${layer}`, kit, layer);
    for (const [species, kit] of (ring.speciesFlowerKits ?? []).entries()) {
      builder.addKind(`${ring.name}:flowers:${species}`, kit, 'flowers');
    }
    const own = named.map(([layer]) => layer);
    layers.set(ring, ring.speciesFlowerKits ? [...own, 'flowers'] : own);
  }
  return {
    models: builder.models,
    slots: builder.slots,
    layersOf: (ring) => layers.get(ring) ?? [],
    kindOf: (ring, layer, species) => {
      const last = (ring.speciesFlowerKits?.length ?? 0) - 1;
      const suffix =
        layer === 'flowers' && last >= 0 ? `:${Math.min(Math.max(species, 0), last)}` : '';
      return builder.kinds.get(`${ring.name}:${layer}${suffix}`) ?? 0;
    },
  };
}

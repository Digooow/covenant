import {
  type PlantGeometry,
  flowerGeometry,
  grassClumpGeometry,
  pushBlade,
  seededUnit,
} from './world-grass-geometry.model';

type Vec3 = readonly [number, number, number];

export const PLANT_PAINT = {
  LEAF: 0,
  TINT: 1,
  YELLOW: 2,
  WHITE: 3,
  DARK: 4,
} as const;

export const FLOWER_SPECIES = [
  'denteDeLeao',
  'denteDeLeaoSemente',
  'margarida',
  'papoula',
  'espigaRoxa',
  'florSilvestre',
  'trevo',
  'tanchagem',
] as const;
export type FlowerSpecies = (typeof FLOWER_SPECIES)[number];

export interface SpeciesGeometry extends PlantGeometry {
  readonly species: number[];
}

const STEM_WIDTH_M = 0.008;
const LEAF_UV = 0.55;

function pushFan(geo: PlantGeometry, centre: Vec3, rim: readonly Vec3[], paint: number): void {
  const start = geo.positions.length / 3;
  geo.positions.push(...centre);
  geo.normals.push(0, 1, 0);
  geo.uvs.push(paint, 1);
  for (const point of rim) {
    geo.positions.push(...point);
    geo.normals.push(0, 1, 0);
    geo.uvs.push(paint, 1);
  }
  for (let i = 0; i < rim.length; i += 1) {
    geo.indices.push(start, start + 1 + i, start + 1 + ((i + 1) % rim.length));
  }
}

function ring(centre: Vec3, radius: number, count: number, rise = 0, phase = 0): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = phase + (i / count) * Math.PI * 2;
    return [
      centre[0] + Math.cos(angle) * radius,
      centre[1] + rise,
      centre[2] + Math.sin(angle) * radius,
    ];
  });
}

function pushLeaf(geo: PlantGeometry, yaw: number, size: Vec3, paint: number): void {
  const [length, width, rise] = size;
  const dx = Math.cos(yaw);
  const dz = Math.sin(yaw);
  const start = geo.positions.length / 3;
  geo.positions.push(
    0,
    0.01,
    0,
    dx * length * 0.45 - dz * width,
    rise,
    dz * length * 0.45 + dx * width,
    dx * length,
    rise * 0.6,
    dz * length,
    dx * length * 0.45 + dz * width,
    rise,
    dz * length * 0.45 - dx * width,
  );
  geo.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  geo.uvs.push(paint, 0.2, paint, LEAF_UV, paint, 0.75, paint, LEAF_UV);
  geo.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

function pushRosette(geo: PlantGeometry, leaves: number, size: Vec3, seed: number): void {
  for (let i = 0; i < leaves; i += 1) {
    const yaw = (i / leaves) * Math.PI * 2 + seededUnit(seed + i) * 0.6;
    pushLeaf(geo, yaw, size, PLANT_PAINT.LEAF);
  }
}

function pushStem(geo: PlantGeometry, height: number, lean: number, yaw: number): Vec3 {
  pushBlade(geo, [0, 0, 0], [height, STEM_WIDTH_M, lean], yaw);
  return [-Math.sin(yaw) * lean, height, Math.cos(yaw) * lean];
}

function dandelion(): PlantGeometry {
  const geo = { positions: [], normals: [], uvs: [], indices: [] } as PlantGeometry;
  pushRosette(geo, 6, [0.16, 0.035, 0.04], 300);
  const top = pushStem(geo, 0.26, 0.03, 0.3);
  pushFan(geo, [top[0], top[1] + 0.012, top[2]], ring(top, 0.03, 10), PLANT_PAINT.TINT);
  return geo;
}

function seedPuff(): PlantGeometry {
  const geo = { positions: [], normals: [], uvs: [], indices: [] } as PlantGeometry;
  pushRosette(geo, 4, [0.13, 0.03, 0.03], 320);
  const top = pushStem(geo, 0.34, 0.04, 1.2);
  const lower = ring(top, 0.032, 6, -0.012);
  pushFan(
    geo,
    [top[0], top[1] + 0.035, top[2]],
    ring(top, 0.035, 6, 0.008, 0.5),
    PLANT_PAINT.WHITE,
  );
  pushFan(geo, [top[0], top[1] - 0.03, top[2]], lower, PLANT_PAINT.WHITE);
  return geo;
}

function daisy(): PlantGeometry {
  const geo = grassClumpGeometry(2);
  const top = pushStem(geo, 0.3, 0.04, 2);
  for (const point of ring(top, 0.042, 8)) {
    pushFan(
      geo,
      [top[0], top[1], top[2]],
      [point, ring(point, 0.012, 2, 0, 1)[0] ?? point],
      PLANT_PAINT.WHITE,
    );
  }
  pushFan(geo, [top[0], top[1] + 0.008, top[2]], ring(top, 0.014, 6, 0.004), PLANT_PAINT.YELLOW);
  return geo;
}

function poppy(): PlantGeometry {
  const geo = grassClumpGeometry(2);
  const top = pushStem(geo, 0.42, 0.06, 0.8);
  for (const point of ring(top, 0.05, 4, 0.03)) {
    pushFan(geo, top, ring(point, 0.028, 5, 0.005), PLANT_PAINT.TINT);
  }
  pushFan(geo, [top[0], top[1] + 0.02, top[2]], ring(top, 0.012, 5, 0.012), PLANT_PAINT.DARK);
  return geo;
}

function spike(): PlantGeometry {
  const geo = grassClumpGeometry(3);
  const top = pushStem(geo, 0.5, 0.02, 2.6);
  for (let i = 0; i < 6; i += 1) {
    const t = 0.55 + i * 0.08;
    const centre: Vec3 = [top[0] * t, top[1] * t, top[2] * t];
    pushFan(geo, centre, ring(centre, 0.024 - i * 0.002, 4, -0.012, i), PLANT_PAINT.TINT);
  }
  return geo;
}

function clover(): PlantGeometry {
  const geo = { positions: [], normals: [], uvs: [], indices: [] } as PlantGeometry;
  for (let i = 0; i < 5; i += 1) {
    const yaw = seededUnit(340 + i) * Math.PI * 2;
    const reach = 0.04 + seededUnit(350 + i) * 0.09;
    const hub: Vec3 = [
      Math.cos(yaw) * reach,
      0.05 + seededUnit(360 + i) * 0.03,
      Math.sin(yaw) * reach,
    ];
    for (const point of ring(hub, 0.026, 3, 0, yaw)) {
      pushFan(geo, hub, ring(point, 0.016, 3, 0, yaw), PLANT_PAINT.LEAF);
    }
  }
  for (const centre of [
    [0.02, 0.11, 0.01],
    [-0.06, 0.09, 0.05],
  ] as const) {
    pushFan(geo, centre, ring(centre, 0.014, 5, -0.01), PLANT_PAINT.WHITE);
  }
  return geo;
}

function plantain(): PlantGeometry {
  const geo = { positions: [], normals: [], uvs: [], indices: [] } as PlantGeometry;
  pushRosette(geo, 6, [0.17, 0.06, 0.05], 380);
  pushBlade(geo, [0, 0, 0], [0.32, 0.012, 0.05], 0.9);
  return geo;
}

const SPECIES_BUILDERS: Readonly<Record<FlowerSpecies, () => PlantGeometry>> = {
  denteDeLeao: dandelion,
  denteDeLeaoSemente: seedPuff,
  margarida: daisy,
  papoula: poppy,
  espigaRoxa: spike,
  florSilvestre: flowerGeometry,
  trevo: clover,
  tanchagem: plantain,
};

export function speciesGeometry(species: FlowerSpecies): PlantGeometry {
  return SPECIES_BUILDERS[species]();
}

export function flowerKitGeometry(only?: FlowerSpecies): SpeciesGeometry {
  const kit: SpeciesGeometry = { positions: [], normals: [], uvs: [], indices: [], species: [] };
  const included = only ? [only] : FLOWER_SPECIES;
  for (const species of included) {
    const part = speciesGeometry(species);
    const offset = kit.positions.length / 3;
    kit.positions.push(...part.positions);
    kit.normals.push(...part.normals);
    kit.uvs.push(...part.uvs);
    kit.indices.push(...part.indices.map((index) => index + offset));
    const id = only ? -1 : FLOWER_SPECIES.indexOf(species);
    kit.species.push(...part.positions.filter((_, i) => i % 3 === 0).map(() => id));
  }
  return kit;
}

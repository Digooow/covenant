import {
  type PlantGeometry,
  type Vec3,
  emptyPlantGeometry,
  pushArchedBlade,
  pushBlossomHead,
  pushCrossedStem,
  pushCurvedLeaf,
  pushDomedDisk,
  pushRosette,
  pushSculptedPetal,
  seededUnit,
} from './world-botanical-primitives.model';
import { flowerGeometry, grassClumpGeometry } from './world-grass-geometry.model';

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

const STEM_WIDTH_M = 0.007;

function dandelion(): PlantGeometry {
  const geo = emptyPlantGeometry();
  pushRosette(geo, 5, [0.16, 0.032, 0.048, 0.028], 300);
  const topA = pushCrossedStem(geo, [0.01, 0, 0.01], [0.24, STEM_WIDTH_M, 0.03, 0.35]);
  pushBlossomHead(geo, topA, {
    petals: 8,
    radius: 0.038,
    pitch: 0.22,
    cup: 0.009,
    petalPaint: PLANT_PAINT.TINT,
    centerPaint: PLANT_PAINT.TINT,
  });
  for (let i = 0; i < 5; i += 1) {
    pushSculptedPetal(geo, [topA[0], topA[1] + 0.004, topA[2]], {
      yaw: (i / 5) * Math.PI * 2 + 0.3,
      pitch: 0.52,
      length: 0.025,
      width: 0.011,
      cup: 0.006,
      paint: PLANT_PAINT.TINT,
    });
  }
  const topB = pushCrossedStem(geo, [-0.03, 0, -0.02], [0.17, STEM_WIDTH_M * 0.85, 0.04, 2.7]);
  pushBlossomHead(geo, topB, {
    petals: 6,
    radius: 0.028,
    pitch: 0.28,
    cup: 0.007,
    petalPaint: PLANT_PAINT.TINT,
    centerPaint: PLANT_PAINT.TINT,
  });
  return geo;
}

function meadowSpray(): PlantGeometry {
  const geo = emptyPlantGeometry();
  pushRosette(geo, 4, [0.14, 0.024, 0.045, 0.024], 320);
  const branches: readonly [Vec3, number, number, number][] = [
    [[0.01, 0, 0], 0.28, 0.03, 0.4],
    [[-0.025, 0, 0.02], 0.24, 0.05, 2.3],
    [[0.02, 0, -0.025], 0.22, 0.045, 4.4],
  ];
  for (const [base, h, lean, yaw] of branches) {
    const top = pushCrossedStem(geo, base, [h, STEM_WIDTH_M * 0.8, lean, yaw]);
    pushBlossomHead(geo, top, {
      petals: 5,
      radius: 0.022,
      pitch: 0.24,
      cup: 0.006,
      petalPaint: PLANT_PAINT.WHITE,
      centerPaint: PLANT_PAINT.YELLOW,
    });
    const sideTop: Vec3 = [
      top[0] + Math.cos(yaw + 1.2) * 0.035,
      top[1] - 0.03,
      top[2] + Math.sin(yaw + 1.2) * 0.035,
    ];
    pushArchedBlade(
      geo,
      [top[0] * 0.65, h * 0.65, top[2] * 0.65],
      [0.07, 0.005, 0.02],
      yaw + 1.2,
      1,
    );
    pushBlossomHead(geo, sideTop, {
      petals: 4,
      radius: 0.017,
      pitch: 0.28,
      cup: 0.005,
      petalPaint: PLANT_PAINT.WHITE,
      centerPaint: PLANT_PAINT.YELLOW,
    });
  }
  return geo;
}

function daisy(): PlantGeometry {
  const geo = grassClumpGeometry(2, 1, 1);
  pushRosette(geo, 4, [0.12, 0.022, 0.04, 0.02], 335);
  const stems: readonly [Vec3, number, number, number, number][] = [
    [[0, 0, 0], 0.3, 0.035, 1.9, 0.044],
    [[-0.03, 0, 0.02], 0.24, 0.045, 4.1, 0.036],
    [[0.03, 0, -0.015], 0.21, 0.04, 0.4, 0.032],
  ];
  for (const [base, h, lean, yaw, radius] of stems) {
    const top = pushCrossedStem(geo, base, [h, STEM_WIDTH_M, lean, yaw]);
    pushBlossomHead(geo, top, {
      petals: 7,
      radius,
      pitch: 0.16,
      cup: 0.009,
      petalPaint: PLANT_PAINT.WHITE,
      centerPaint: PLANT_PAINT.YELLOW,
    });
  }
  return geo;
}

function poppy(): PlantGeometry {
  const geo = grassClumpGeometry(2, 1, 1);
  pushRosette(geo, 4, [0.14, 0.025, 0.045, 0.02], 350);
  const topA = pushCrossedStem(geo, [0, 0, 0], [0.38, STEM_WIDTH_M, 0.05, 0.8]);
  for (let i = 0; i < 4; i += 1) {
    pushSculptedPetal(geo, topA, {
      yaw: (i / 4) * Math.PI * 2 + 0.35,
      pitch: 0.56,
      length: 0.056,
      width: 0.042,
      cup: 0.022,
      paint: PLANT_PAINT.TINT,
    });
  }
  pushDomedDisk(geo, [topA[0], topA[1] + 0.008, topA[2]], {
    radius: 0.017,
    height: 0.015,
    segments: 5,
    paint: PLANT_PAINT.DARK,
  });
  const topB = pushCrossedStem(geo, [-0.03, 0, 0.02], [0.28, STEM_WIDTH_M * 0.85, 0.06, 3.2]);
  pushDomedDisk(geo, topB, {
    radius: 0.014,
    height: 0.02,
    segments: 5,
    paint: PLANT_PAINT.TINT,
  });
  return geo;
}

function spike(): PlantGeometry {
  const geo = grassClumpGeometry(2, 1, 1);
  pushRosette(geo, 4, [0.15, 0.026, 0.05, 0.022], 365);
  const spires: readonly [Vec3, number, number, number][] = [
    [[0, 0, 0], 0.46, 0.025, 2.6],
    [[0.03, 0, 0.02], 0.38, 0.04, 0.5],
    [[-0.03, 0, -0.02], 0.34, 0.045, 4.7],
  ];
  for (const [base, h, lean, yaw] of spires) {
    const top = pushCrossedStem(geo, base, [h, STEM_WIDTH_M, lean, yaw]);
    for (let ringIdx = 0; ringIdx < 5; ringIdx += 1) {
      const t = 0.52 + ringIdx * 0.095;
      const centre: Vec3 = [
        base[0] + (top[0] - base[0]) * t * t,
        h * t,
        base[2] + (top[2] - base[2]) * t * t,
      ];
      const petalRadius = 0.028 - ringIdx * 0.0028;
      for (let p = 0; p < 3; p += 1) {
        pushSculptedPetal(geo, centre, {
          yaw: (p / 3) * Math.PI * 2 + ringIdx * 0.95,
          pitch: 0.32,
          length: petalRadius,
          width: petalRadius * 0.55,
          cup: 0.006,
          paint: PLANT_PAINT.TINT,
        });
      }
    }
  }
  return geo;
}

function clover(): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < 5; i += 1) {
    const yaw = (i / 5) * Math.PI * 2 + seededUnit(340 + i) * 0.6;
    const reach = 0.04 + seededUnit(350 + i) * 0.09;
    const hub: Vec3 = [
      Math.cos(yaw) * reach,
      0.045 + seededUnit(360 + i) * 0.035,
      Math.sin(yaw) * reach,
    ];
    pushArchedBlade(geo, [hub[0] * 0.4, 0, hub[2] * 0.4], [hub[1], 0.004, 0.02], yaw, 1);
    for (let leaf = 0; leaf < 3; leaf += 1) {
      pushCurvedLeaf(geo, hub, {
        yaw: yaw + (leaf / 3) * Math.PI * 2,
        length: 0.042,
        width: 0.022,
        arch: 0.012,
        droop: 0.016,
        paint: PLANT_PAINT.LEAF,
      });
    }
  }
  for (const centre of [
    [0.02, 0.1, 0.01],
    [-0.05, 0.085, 0.04],
  ] as const) {
    pushBlossomHead(geo, centre, {
      petals: 5,
      radius: 0.016,
      pitch: 0.35,
      cup: 0.005,
      petalPaint: PLANT_PAINT.WHITE,
      centerPaint: PLANT_PAINT.WHITE,
    });
  }
  return geo;
}

function plantain(): PlantGeometry {
  const geo = emptyPlantGeometry();
  pushRosette(geo, 6, [0.18, 0.048, 0.06, 0.032], 380);
  pushCrossedStem(geo, [0, 0, 0], [0.3, 0.009, 0.04, 0.9]);
  pushCrossedStem(geo, [-0.02, 0, 0.02], [0.24, 0.008, 0.05, 3.1]);
  return geo;
}

const SPECIES_BUILDERS: Readonly<Record<FlowerSpecies, () => PlantGeometry>> = {
  denteDeLeao: dandelion,
  denteDeLeaoSemente: meadowSpray,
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

export function farFlowerGeometry(): SpeciesGeometry {
  const geo = grassClumpGeometry(2, 1, 1);
  const blooms: readonly [Vec3, number, number][] = [
    [[0.03, 0.24, 0.01], 0.055, 0.3],
    [[-0.03, 0.19, -0.02], 0.045, 1.8],
  ];
  for (const [top, radius, yawOffset] of blooms) {
    for (let i = 0; i < 2; i += 1) {
      pushSculptedPetal(geo, top, {
        yaw: yawOffset + i * Math.PI * 0.5,
        pitch: 0.28,
        length: radius,
        width: radius * 0.65,
        cup: 0.008,
        paint: PLANT_PAINT.TINT,
      });
    }
  }
  return {
    ...geo,
    species: Array.from({ length: geo.positions.length / 3 }, () => -1),
  };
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

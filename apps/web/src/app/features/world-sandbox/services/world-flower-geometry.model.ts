import {
  type PlantGeometry,
  type Vec3,
  pushSculptedPetal,
} from './world-botanical-primitives.model';
import {
  FLOWER_SPECIES,
  type FlowerSpecies,
  PLANT_PAINT,
  speciesGeometry,
} from './world-flower-species.model';
import { grassClumpGeometry } from './world-grass-geometry.model';

export interface SpeciesGeometry extends PlantGeometry {
  readonly species: number[];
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

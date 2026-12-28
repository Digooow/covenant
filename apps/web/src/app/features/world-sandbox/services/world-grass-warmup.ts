import type { LayerKit, GrassRing } from './world-grass-rings.view';
import { acquireSectorMesh, fillSectorMesh, releaseSectorMesh } from './world-grass-sector-buffers';
import { FLAT_SLOPE } from './world-grass-slope.model';
import type { ShaderWarmTarget } from './world-shader-warmup';
import type { Scene } from '@babylonjs/core/scene';

const TINT = new Float32Array([1, 1, 1, 1]);
/** Um tufo na origem, sem giro e escala 1, no formato compacto. */
const ONE_TUFT = new Float32Array([1, 0, 1, 0, 0, 0, FLAT_SLOPE]);

/**
 * Uma malha de setor por tipo de grama e flor de todos os anéis (inclusive as de
 * biomas longe daqui), com uma instância, para compilar o efeito na entrada. Pronta,
 * ela volta para a reserva de malhas e é reaproveitada pelo primeiro setor do tipo.
 */
export function grassWarmTargets(scene: Scene, rings: readonly GrassRing[]): ShaderWarmTarget[] {
  const kits = new Set<LayerKit>();
  for (const ring of rings) {
    for (const kit of Object.values(ring.kits)) kits.add(kit);
    for (const kit of ring.speciesFlowerKits ?? []) kits.add(kit);
  }
  const targets: ShaderWarmTarget[] = [];
  let index = 0;
  for (const kit of kits) {
    const mesh = acquireSectorMesh(scene, `world-grass-warmup-${index}`, kit);
    index += 1;
    fillSectorMesh(mesh, kit, [{ transforms: ONE_TUFT.slice(), tints: TINT.slice(), count: 1 }], 1);
    mesh.isVisible = false;
    targets.push({
      mesh,
      release: () => {
        mesh.isVisible = true;
        releaseSectorMesh(mesh, kit);
      },
    });
  }
  return targets;
}

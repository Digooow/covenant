import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { attachPlanetCurvature } from './world-curvature.model';
import foliageShaders from './world-foliage-shaders.data.json';

/**
 * Contorno do herói através das copas, com a câmera acima delas: as folhas ficam inteiras
 * (nada some visto de cima) e só a parte do herói escondida aparece, clara e transparente.
 * Uma cópia das malhas com esqueleto (mesma geometria; a sombra de contato fica de fora) desenha num grupo depois do mundo,
 * só onde algo está na frente (`GREATER` na profundidade do mundo).
 */
export const HERO_XRAY = {
  RENDERING_GROUP: 1,
  /** Mesma altura em que as folhas deixam de abrir a linha de visão. */
  OVERHEAD_FROM_M: foliageShaders.sight.OVERHEAD_START_M,
  ALPHA: 0.32,
  COLOR: [0.98, 0.9, 0.62] as const,
  /** Puxa a cópia para a frente: onde o herói aparece, ela nunca passa no teste. */
  DEPTH_PULL: -2,
} as const;

interface XrayPair {
  readonly source: Mesh;
  readonly ghost: Mesh;
}

export interface HeroXray {
  /** `heightAboveHeroM`: altura da câmera acima do alvo dela (o herói). */
  readonly update: (root: TransformNode, heightAboveHeroM: number) => void;
  readonly dispose: () => void;
}

function createXrayMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('hero-xray', scene);
  const [r, g, b] = HERO_XRAY.COLOR;
  material.emissiveColor = new Color3(r, g, b);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.alpha = HERO_XRAY.ALPHA;
  material.disableDepthWrite = true;
  material.depthFunction = Constants.GREATER;
  material.zOffset = HERO_XRAY.DEPTH_PULL;
  material.backFaceCulling = true;
  attachPlanetCurvature(material);
  return material;
}

function cloneGhost(source: Mesh, material: StandardMaterial): Mesh {
  const ghost = source.clone(`${source.name}-xray`, source.parent, true);
  ghost.skeleton = source.skeleton;
  ghost.morphTargetManager = source.morphTargetManager;
  ghost.material = material;
  ghost.renderingGroupId = HERO_XRAY.RENDERING_GROUP;
  ghost.isPickable = false;
  ghost.receiveShadows = false;
  return ghost;
}

export function createHeroXray(scene: Scene): HeroXray {
  scene.setRenderingAutoClearDepthStencil(HERO_XRAY.RENDERING_GROUP, false, false, false);
  let material: StandardMaterial | null = null;
  let root: TransformNode | null = null;
  let pairs: XrayPair[] = [];
  let shown = false;

  const clear = () => {
    for (const pair of pairs) pair.ghost.dispose(false, false);
    pairs = [];
    root = null;
  };
  const rebuild = (next: TransformNode) => {
    clear();
    material ??= createXrayMaterial(scene);
    const ghostMaterial = material;
    root = next;
    pairs = next
      .getChildMeshes(false)
      .filter(
        (mesh): mesh is Mesh =>
          mesh instanceof Mesh && mesh.skeleton !== null && mesh.getTotalVertices() > 0,
      )
      .map((source) => ({ source, ghost: cloneGhost(source, ghostMaterial) }));
  };

  return {
    update: (next, heightAboveHeroM) => {
      const wanted = heightAboveHeroM >= HERO_XRAY.OVERHEAD_FROM_M;
      if (!wanted) {
        if (shown) for (const pair of pairs) pair.ghost.setEnabled(false);
        shown = false;
        return;
      }
      if (next !== root || pairs.some((pair) => pair.source.isDisposed())) rebuild(next);
      for (const pair of pairs) {
        pair.ghost.setEnabled(pair.source.isEnabled());
        pair.ghost.isVisible = pair.source.isVisible;
      }
      shown = true;
    },
    dispose: () => {
      clear();
      material?.dispose();
      material = null;
    },
  };
}

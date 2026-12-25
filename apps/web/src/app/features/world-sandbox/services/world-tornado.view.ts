import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type PlanarPoint,
  type WorldMapLayout,
  type WorldWeatherAlert,
  nearestImage,
  sampleSurfaceHeight,
  worldPointForEarth,
} from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Funil de tornado (MEL-62, ceu-e-clima-real.md §5.4): um por alerta oficial de tornado, na posição
 * mapeada do centro do alerta. Só visual: não arrasta nem fere. O funil vai do chão à base das
 * nuvens baixas (escala visual do céu, não da miniatura).
 */
const TORNADO = {
  SHADER: 'covenantTornadoFunnel',
  MAX_FUNNELS: 4,
  HEIGHT_M: 1_600,
  TOP_DIAMETER_M: 320,
  BOTTOM_DIAMETER_M: 26,
  TESSELLATION: 32,
  FADE_PER_SEC: 1 / 60,
} as const;

export interface TornadoFrame {
  readonly alerts: readonly WorldWeatherAlert[];
  readonly reference: PlanarPoint;
  readonly timeSec: number;
  readonly dtSec: number;
  readonly light: number;
}

export interface WorldTornadoes {
  readonly funnels: readonly Mesh[];
  readonly update: (frame: TornadoFrame) => void;
  readonly dispose: () => void;
}

interface Funnel {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  strength: number;
}

function createFunnel(scene: Scene, index: number): Funnel {
  const material = new ShaderMaterial(`world-tornado-mat-${index}`, scene, TORNADO.SHADER, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'viewProjection', 'time', 'strength', 'light'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_COMBINE;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  const mesh = CreateCylinder(
    `world-tornado-${index}`,
    {
      height: TORNADO.HEIGHT_M,
      diameterTop: TORNADO.TOP_DIAMETER_M,
      diameterBottom: TORNADO.BOTTOM_DIAMETER_M,
      tessellation: TORNADO.TESSELLATION,
      cap: Mesh.NO_CAP,
    },
    scene,
  );
  mesh.material = material;
  mesh.isPickable = false;
  mesh.isVisible = false;
  return { mesh, material, strength: 0 };
}

function hasActiveFunnel(funnels: readonly Funnel[]): boolean {
  for (const funnel of funnels) {
    if (funnel.strength > 0) return true;
  }
  return false;
}

function syncFunnelUniforms(funnel: Funnel, frame: TornadoFrame): void {
  funnel.mesh.isVisible = funnel.strength > 0;
  if (!funnel.mesh.isVisible) return;
  funnel.material.setFloat('time', frame.timeSec);
  funnel.material.setFloat('strength', funnel.strength);
  funnel.material.setFloat('light', frame.light);
}

function updateFunnel(
  funnel: Funnel,
  alert: WorldWeatherAlert,
  layout: WorldMapLayout,
  frame: TornadoFrame,
  step: number,
): void {
  funnel.strength = Math.min(1, funnel.strength + step);
  const point = worldPointForEarth(layout, alert);
  const near = nearestImage(layout, frame.reference, { x: point.x, y: 0, z: point.z });
  const ground = sampleSurfaceHeight(layout, near);
  funnel.mesh.position.set(near.x, ground + TORNADO.HEIGHT_M / 2, near.z);
  syncFunnelUniforms(funnel, frame);
}

function fadeOutFunnel(funnel: Funnel, frame: TornadoFrame, step: number): void {
  if (funnel.strength <= 0) return;
  funnel.strength = Math.max(0, funnel.strength - step);
  syncFunnelUniforms(funnel, frame);
}

export function createWorldTornadoes(scene: Scene, layout: WorldMapLayout): WorldTornadoes {
  Effect.ShadersStore[`${TORNADO.SHADER}VertexShader`] ??= skyShaders.funnelVertex.join('\n');
  Effect.ShadersStore[`${TORNADO.SHADER}FragmentShader`] ??= skyShaders.funnelFragment.join('\n');
  const funnels = Array.from({ length: TORNADO.MAX_FUNNELS }, (_, i) => createFunnel(scene, i));
  return {
    funnels: funnels.map((funnel) => funnel.mesh),
    update: (frame) => {
      const step = TORNADO.FADE_PER_SEC * frame.dtSec;
      let matched = 0;
      for (const alert of frame.alerts) {
        if (alert.kind !== 'tornado' || matched >= funnels.length) continue;
        const funnel = funnels[matched];
        if (funnel) updateFunnel(funnel, alert, layout, frame, step);
        matched += 1;
      }
      if (matched === 0 && !hasActiveFunnel(funnels)) return;
      for (let i = matched; i < funnels.length; i += 1) {
        const funnel = funnels[i];
        if (funnel) fadeOutFunnel(funnel, frame, step);
      }
    },
    dispose: () => {
      for (const funnel of funnels) {
        funnel.mesh.dispose(false, false);
        funnel.material.dispose();
      }
    },
  };
}

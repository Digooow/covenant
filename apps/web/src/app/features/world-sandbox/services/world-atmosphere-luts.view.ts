import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { ProceduralTexture } from '@babylonjs/core/Materials/Textures/Procedurals/proceduralTexture';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { registerAtmosphereShaders } from './world-atmosphere.shaders';
import type { SkyVec3 } from './world-sky-dome.view';

/**
 * Tabelas da atmosfera (MEL-68, doc 38 §5.1): transmitância (feita uma vez) e vista do céu
 * (refeita quando a altura da câmera, o sol ou a lua mudam). O domo do céu só lê a segunda.
 */
const LUT_SIZES: Readonly<
  Record<HardwareTier, { readonly width: number; readonly height: number }>
> = {
  ultra: { width: 256, height: 128 },
  balanced: { width: 224, height: 112 },
  lite: { width: 192, height: 96 },
};

const TRANSMITTANCE_SIZE = { width: 256, height: 64 } as const;

/** Refaz a vista do céu quando a câmera sobe/desce isso (m) ou o sol/lua giram isso (cos). */
const REFRESH = { HEIGHT_M: 4, DIR_DOT: 0.99999, MOON_POWER: 0.002 } as const;

export interface AtmosphereLutFrame {
  readonly cameraHeightM: number;
  readonly sunDir: SkyVec3;
  readonly moonDir: SkyVec3;
  readonly moonPower: number;
}

export interface AtmosphereLuts {
  readonly transmittance: ProceduralTexture;
  readonly skyView: ProceduralTexture;
  readonly update: (frame: AtmosphereLutFrame) => void;
  readonly dispose: () => void;
}

function lutTextureType(scene: Scene): number {
  const caps = scene.getEngine().getCaps();
  if (caps.textureHalfFloatRender) return Constants.TEXTURETYPE_HALF_FLOAT;
  if (caps.textureFloatRender) return Constants.TEXTURETYPE_FLOAT;
  return Constants.TEXTURETYPE_UNSIGNED_BYTE;
}

function createLut(
  scene: Scene,
  name: string,
  size: { readonly width: number; readonly height: number },
  shader: string,
): ProceduralTexture {
  const texture = new ProceduralTexture(
    name,
    { width: size.width, height: size.height },
    shader,
    scene,
    null,
    false,
    false,
    lutTextureType(scene),
  );
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

function changed(last: AtmosphereLutFrame | null, next: AtmosphereLutFrame): boolean {
  if (!last) return true;
  const turned = (a: SkyVec3, b: SkyVec3): boolean =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < REFRESH.DIR_DOT;
  return (
    Math.abs(last.cameraHeightM - next.cameraHeightM) > REFRESH.HEIGHT_M ||
    Math.abs(last.moonPower - next.moonPower) > REFRESH.MOON_POWER ||
    turned(last.sunDir, next.sunDir) ||
    turned(last.moonDir, next.moonDir)
  );
}

export function createAtmosphereLuts(scene: Scene, tier: HardwareTier): AtmosphereLuts {
  const names = registerAtmosphereShaders(tier);
  const transmittance = createLut(
    scene,
    'world-atmo-transmittance',
    TRANSMITTANCE_SIZE,
    names.transmittance,
  );
  transmittance.refreshRate = 0;
  const skyView = createLut(scene, 'world-atmo-sky-view', LUT_SIZES[tier], names.skyView);
  skyView.wrapU = Texture.WRAP_ADDRESSMODE;
  skyView.setTexture('transmittanceLut', transmittance);
  skyView.refreshRate = 0;
  transmittance.onGeneratedObservable.addOnce(() => skyView.resetRefreshCounter());
  const sun = new Vector3(0, 1, 0);
  const moon = new Vector3(0, -1, 0);
  // O ProceduralTexture monta o shader com os uniforms conhecidos na primeira checagem de
  // pronto; um uniform registrado depois nunca chega à placa. Sem isso a tabela ficava
  // calculada a 0 m e, voando, o céu abaixo do horizonte virava uma parede de chão.
  skyView.setVector3('sunDir', sun);
  skyView.setVector3('moonDir', moon);
  skyView.setFloat('moonPower', 0);
  skyView.setFloat('cameraHeight', 1);
  let last: AtmosphereLutFrame | null = null;
  return {
    transmittance,
    skyView,
    update: (frame) => {
      if (!changed(last, frame)) return;
      last = frame;
      skyView.setVector3('sunDir', sun.set(...frame.sunDir));
      skyView.setVector3('moonDir', moon.set(...frame.moonDir));
      skyView.setFloat('moonPower', frame.moonPower);
      skyView.setFloat('cameraHeight', frame.cameraHeightM);
      skyView.resetRefreshCounter();
    },
    dispose: () => {
      skyView.dispose();
      transmittance.dispose();
    },
  };
}

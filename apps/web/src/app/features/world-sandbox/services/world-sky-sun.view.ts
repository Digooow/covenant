import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import type { AtmosphereLuts } from './world-atmosphere-luts.view';
import { atmosphereGlslHeader } from './world-atmosphere.shaders';
import type { SkyVec3 } from './world-sky-dome.view';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Sol no espaço (pedido do responsável, 26/12): um astro distante e gigantesco, desenhado como
 * camada própria atrás de tudo. O disco tem 4° (7,5× o real) com borda escurecida e granulação,
 * coroa com raios e um halo largo que encolhe quando o ar some no voo alto. A cor vem da
 * transmitância do ar (dourado e vermelho perto do horizonte) e a curva do planeta tapa o disco
 * de verdade, pixel a pixel. A posição é a do relógio real (`sky-ephemeris`), então ele anda
 * pelo céu com as horas. O brilho da lua usa o mesmo quadro, só com coroa e halo.
 */
export interface SkyGlowLook {
  /** Raio angular do disco (graus); 0 desenha só a coroa e o halo. */
  readonly discRadiusDeg: number;
  readonly discPower: number;
  /** Escurecimento da borda (0 a 1) e força da granulação. */
  readonly limb: number;
  readonly grain: number;
  readonly coronaDeg: number;
  readonly coronaPower: number;
  readonly glareDeg: number;
  readonly glarePower: number;
  /** Meio-tamanho angular do quadro que leva o brilho (graus). */
  readonly spreadDeg: number;
  readonly tint: SkyVec3;
  /** Ordem entre as camadas transparentes do céu (menor desenha antes). */
  readonly order: number;
}

export const SKY_SUN_LOOK: SkyGlowLook = {
  discRadiusDeg: 2,
  discPower: 2.4,
  limb: 0.55,
  grain: 0.16,
  coronaDeg: 0.7,
  coronaPower: 1.6,
  glareDeg: 9,
  glarePower: 0.22,
  spreadDeg: 38,
  tint: [1, 0.93, 0.82],
  order: 3,
};

export const SKY_MOON_GLOW_LOOK: SkyGlowLook = {
  /** Raio do disco da lua (`SKY_MOON`): o brilho fica só em volta, sem lavar a face. */
  discRadiusDeg: 1.2,
  discPower: 0,
  limb: 0,
  grain: 0,
  coronaDeg: 0.9,
  coronaPower: 0.35,
  glareDeg: 6,
  glarePower: 0.07,
  spreadDeg: 22,
  tint: [0.78, 0.86, 1],
  order: 4,
};

const SKY_GLOW = { SHADER: 'covenantSkyGlow' } as const;
const DEG = Math.PI / 180;

export interface SkyGlowFrame {
  readonly dir: SkyVec3;
  readonly cameraPos: Vector3;
  /** Quanto as nuvens escondem o astro (0 a 1). */
  readonly veil: number;
  /** Multiplica o brilho (fase da lua, 1 no sol). */
  readonly strength: number;
  readonly timeSec: number;
}

export interface WorldSkyGlow {
  readonly mesh: Mesh;
  readonly update: (frame: SkyGlowFrame) => void;
  readonly dispose: () => void;
}

function registerGlowShader(tier: HardwareTier): string {
  const name = `${SKY_GLOW.SHADER}_${tier}`;
  Effect.ShadersStore[`${name}VertexShader`] ??= skyShaders.sunVertex.join('\n');
  Effect.ShadersStore[`${name}FragmentShader`] ??= skyShaders.sunFragment
    .join('\n')
    .replace('__ATMO_HEADER__', atmosphereGlslHeader(tier));
  return name;
}

function glowQuad(name: string, scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  data.indices = [0, 1, 2, 0, 2, 3];
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

function glowMaterial(name: string, scene: Scene, tier: HardwareTier, look: SkyGlowLook) {
  const material = new ShaderMaterial(`${name}-mat`, scene, registerGlowShader(tier), {
    attributes: ['position'],
    uniforms: [
      'viewProjection',
      'cameraPos',
      'lightDir',
      'radius',
      'spread',
      'cameraHeight',
      'disc',
      'halo',
      'tint',
      'veil',
      'time',
    ],
    samplers: ['transmittanceLut'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setFloat('spread', Math.tan(look.spreadDeg * DEG));
  material.setVector4(
    'disc',
    new Vector4(look.discRadiusDeg * DEG, look.discPower, look.limb, look.grain),
  );
  material.setVector4(
    'halo',
    new Vector4(look.coronaDeg * DEG, look.coronaPower, look.glareDeg * DEG, look.glarePower),
  );
  material.freeze();
  return material;
}

/** Quadro de brilho de um astro (disco opcional, coroa e halo) que segue a câmera. */
export function createSkyGlow(
  scene: Scene,
  options: {
    readonly name: string;
    readonly tier: HardwareTier;
    readonly luts: AtmosphereLuts;
    readonly radiusM: number;
    readonly look: SkyGlowLook;
  },
): WorldSkyGlow {
  const { name, tier, luts, radiusM, look } = options;
  const material = glowMaterial(name, scene, tier, look);
  material.setTexture('transmittanceLut', luts.transmittance);
  material.setFloat('radius', radiusM);
  const mesh = glowQuad(name, scene);
  mesh.material = material;
  mesh.alphaIndex = look.order;
  const dir = new Vector3(0, 1, 0);
  const tint = new Color3(1, 1, 1);
  return {
    mesh,
    update: (frame) => {
      const visible = frame.strength > 0.001 && frame.veil < 0.995;
      mesh.isVisible = visible;
      if (!visible) return;
      material.setVector3('lightDir', dir.set(...frame.dir));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('cameraHeight', frame.cameraPos.y);
      material.setFloat('veil', frame.veil);
      material.setFloat('time', frame.timeSec);
      const [r, g, b] = look.tint;
      material.setColor3(
        'tint',
        tint.set(r * frame.strength, g * frame.strength, b * frame.strength),
      );
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}

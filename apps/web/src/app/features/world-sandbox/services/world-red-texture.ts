import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Textura de um canal (8 bits) que funciona no WebGL2 e no WebGPU. A antiga
 * `RawTexture.CreateLuminanceTexture` não existe no WebGPU e derrubava a montagem do mundo;
 * os shaders leem só o canal `.r`, então o formato vermelho dá o mesmo resultado.
 */
export function createSingleChannelTexture(
  data: Uint8Array,
  size: number,
  scene: Scene,
  samplingMode: number,
): RawTexture {
  return new RawTexture(
    data,
    size,
    size,
    Constants.TEXTUREFORMAT_R,
    scene,
    false,
    false,
    samplingMode,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
}

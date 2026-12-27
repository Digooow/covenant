import type { HardwareTier } from '@covenant/shared';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { KhronosTextureContainer2 } from '@babylonjs/core/Misc/khronosTextureContainer2';
import type { TreeFileTier } from './world-scenery-detail.model';

/**
 * Escolha do Rodrigo (2026-12-26): no Lite as árvores e plantas de perto usam os modelos `-ultra`
 * com as texturas pela metade. As texturas desses arquivos somam ~380 MB decodificadas contra
 * ~75 MB dos `-lite`; pela metade ficam ~95 MB, e com a câmera do Lite (até 14 m) numa tela de
 * celular a diferença quase não aparece. Equilibrado e Ultra carregam a textura inteira.
 */
export const LITE_CLOSE_TEXTURE_SCALE = 0.5;

/** Textura menor que isto fica como está: não vale o trabalho de decodificar de novo. */
export const SHRINK_MIN_SIZE_PX = 256;

/** Plantas e pedrinhas baixas (até 2 m) não precisam de textura 1024 px mesmo no Ultra (MEL-85). */
export const MICRO_PROP_MAX_HEIGHT_M = 2;

export function closeTextureScaleFor(deviceTier: HardwareTier, fileTier: TreeFileTier): number {
  return deviceTier === 'lite' && fileTier === 'ultra' ? LITE_CLOSE_TEXTURE_SCALE : 1;
}

export function textureScaleForModel(
  deviceTier: HardwareTier,
  fileTier: TreeFileTier,
  modelHeightM: number,
): number {
  if (deviceTier === 'ultra') return 1;
  if (closeTextureScaleFor(deviceTier, fileTier) < 1) return LITE_CLOSE_TEXTURE_SCALE;
  return modelHeightM <= MICRO_PROP_MAX_HEIGHT_M ? LITE_CLOSE_TEXTURE_SCALE : 1;
}

export type ShrinkDecoder = (image: Blob, width: number, height: number) => Promise<ImageBitmap>;

/** Decodifica já no tamanho menor, com as mesmas opções que o Babylon usa ao carregar imagem. */
export const decodeShrunk: ShrinkDecoder = (image, width, height) =>
  createImageBitmap(image, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: 'high',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });

function sourceBytes(texture: Texture): Uint8Array | null {
  const data = texture._buffer;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

async function shrinkTexture(texture: BaseTexture, scale: number, decode: ShrinkDecoder) {
  if (!(texture instanceof Texture) || !texture.url) return;
  if (texture.mimeType === 'image/ktx2' || texture.url.toLowerCase().endsWith('.ktx2')) return;
  const bytes = sourceBytes(texture);
  const { width, height } = texture.getSize();
  if (!bytes || KhronosTextureContainer2.IsValid(bytes)) return;
  if (Math.min(width, height) < SHRINK_MIN_SIZE_PX) return;
  const image = new Blob([bytes.slice()], { type: texture.mimeType ?? 'image/webp' });
  const bitmap = await decode(image, Math.round(width * scale), Math.round(height * scale));
  if (texture.getScene()?.isDisposed !== false) {
    bitmap.close();
    return;
  }
  await new Promise<void>((resolve) => {
    texture.updateURL(`${texture.url}#metade`, bitmap, resolve);
  });
}

/** Troca cada textura carregada de um modelo pela mesma imagem em `scale` do tamanho. */
export async function shrinkTextures(
  textures: readonly BaseTexture[],
  scale: number,
  decode: ShrinkDecoder = decodeShrunk,
): Promise<void> {
  if (scale >= 1) return;
  await Promise.all(textures.map((texture) => shrinkTexture(texture, scale, decode)));
}

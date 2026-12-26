export const TERRAIN_TEXTURE_RGBA_CHANNELS = 4;

export async function fetchTerrainLayerBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok) throw new Error(`Textura de terreno indisponível: ${url}`);
  return response.blob();
}

async function decodeLayerInto(
  blob: Blob,
  size: number,
  context: OffscreenCanvasRenderingContext2D,
  packed: Uint8Array,
  offset: number,
): Promise<void> {
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: 'high',
  });
  try {
    context.drawImage(bitmap, 0, 0);
    packed.set(context.getImageData(0, 0, size, size).data, offset);
  } finally {
    // Libera imediatamente o bitmap decodificado para não acumular todas as camadas na RAM/GPU.
    bitmap.close();
  }
}

export async function decodeTerrainBlobsIntoPacked(
  blobs: readonly Blob[],
  size: number,
): Promise<Uint8Array> {
  const layerBytes = size * size * TERRAIN_TEXTURE_RGBA_CHANNELS;
  const packed = new Uint8Array(layerBytes * blobs.length);
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D indisponível para montar as texturas do terreno.');
  // Decodifica uma camada por vez via cadeia de Promises (evita pico de N ImageBitmaps e no-await-in-loop).
  await blobs.reduce<Promise<void>>(
    (chain, blob, index) =>
      chain.then(() => decodeLayerInto(blob, size, context, packed, index * layerBytes)),
    Promise.resolve(),
  );
  return packed;
}

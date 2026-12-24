import { getWorldMapLayout } from '@covenant/shared';
import {
  ATLAS_MAP_CONFIG,
  type AtlasMapPaintRequest,
  type AtlasMapPaintSlice,
  AtlasMapRaster,
} from './world-atlas-map.model';

addEventListener('message', (event: MessageEvent<AtlasMapPaintRequest>) => {
  const { mapId, view, fromPixel, toPixel } = event.data;
  const raster = new AtlasMapRaster(getWorldMapLayout(mapId), view);
  raster.skipTo(fromPixel);
  const end = Math.min(toPixel ?? raster.totalPixels, raster.totalPixels);
  while (raster.paintedPixels < end) {
    const start = raster.paintedPixels;
    raster.paintPixels(Math.min(ATLAS_MAP_CONFIG.WORKER_SLICE_PIXELS, end - start));
    const rgba = raster.rgba.slice(
      start * ATLAS_MAP_CONFIG.RGBA_STRIDE,
      raster.paintedPixels * ATLAS_MAP_CONFIG.RGBA_STRIDE,
    );
    const slice: AtlasMapPaintSlice = { start, rgba };
    postMessage(slice, { transfer: [rgba.buffer] });
  }
});

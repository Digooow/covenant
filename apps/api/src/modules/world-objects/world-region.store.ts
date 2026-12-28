import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DEFAULT_WORLD_MAP_ID,
  FIXED_REGION,
  type RegionObjects,
  decodeRegionObjects,
  getWorldMapLayout,
} from '@covenant/shared';

/** `src/` e `dist/` ficam à mesma distância da pasta da API. */
const REGIONS_DIR = resolve(__dirname, '../../../assets/world-regions');
const ETAG_LENGTH = 24;

export type RegionFileKind = 'objects' | 'carpet';

/**
 * Caminhos escritos aqui, nunca montados com o que chega no pedido: o número da região só escolhe
 * uma linha desta tabela.
 */
const REGION_FILES: ReadonlyMap<
  string,
  Readonly<Record<RegionFileKind, string>>
> = new Map([
  [
    FIXED_REGION.id,
    {
      objects: resolve(REGIONS_DIR, `${FIXED_REGION.id}.objects.bin`),
      carpet: resolve(REGIONS_DIR, `${FIXED_REGION.id}.carpet.bin`),
    },
  ],
]);

function regionFilePath(regionId: string, kind: RegionFileKind): string {
  const path = REGION_FILES.get(regionId)?.[kind];
  if (!path) throw new NotFoundException('Região do mundo não encontrada.');
  return path;
}

export interface RegionFile {
  readonly bytes: Buffer;
  readonly etag: string;
}

/**
 * Dono da lista fixa de objetos: lê os arquivos da região uma vez por processo e serve os mesmos
 * bytes a todo jogador.
 */
@Injectable()
export class WorldRegionStore {
  private readonly files = new Map<string, Promise<RegionFile>>();
  private readonly regions = new Map<string, Promise<RegionObjects>>();

  file(regionId: string, kind: RegionFileKind): Promise<RegionFile> {
    return this.once(this.files, `${regionId}.${kind}`, async () => {
      const bytes = await readFile(regionFilePath(regionId, kind));
      const digest = createHash('sha256').update(bytes).digest('hex');
      return { bytes, etag: `"${digest.slice(0, ETAG_LENGTH)}"` };
    });
  }

  objects(regionId: string): Promise<RegionObjects> {
    return this.once(this.regions, regionId, async () => {
      const { bytes } = await this.file(regionId, 'objects');
      return decodeRegionObjects(
        getWorldMapLayout(DEFAULT_WORLD_MAP_ID),
        bytes,
      );
    });
  }

  /** Uma leitura só, mesmo com pedidos juntos; a que falha pode ser tentada de novo. */
  private once<T>(
    cache: Map<string, Promise<T>>,
    key: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const cached = cache.get(key);
    if (cached) return cached;
    const pending = load().catch((error: unknown) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, pending);
    return pending;
  }
}

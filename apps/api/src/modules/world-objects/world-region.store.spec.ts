import { NotFoundException } from '@nestjs/common';
import { FIXED_REGION } from '@covenant/shared';
import { WorldRegionStore } from './world-region.store';

describe('WorldRegionStore', () => {
  const store = new WorldRegionStore();

  it('lê o arquivo da região uma vez e devolve sempre os mesmos bytes', async () => {
    const [first, second] = await Promise.all([
      store.file(FIXED_REGION.id, 'objects'),
      store.file(FIXED_REGION.id, 'objects'),
    ]);
    expect(second).toBe(first);
    expect(first.bytes.byteLength).toBeGreaterThan(0);
    expect(first.etag).toMatch(/^"[0-9a-f]{24}"$/);
  });

  it('abre a lista fixa e acha cada árvore pelo número dela', async () => {
    const region = await store.objects(FIXED_REGION.id);
    const chunk = { cx: 68, cz: 60 };
    const [object] = region.inChunk(chunk);
    expect(object).toBeDefined();
    expect(region.byId(object?.id ?? '')).toEqual(object);
  });

  it('só abre as regiões da tabela, sem montar caminho com o que chega no pedido', async () => {
    for (const regionId of ['regiao-que-nao-existe', '../../package']) {
      await expect(store.file(regionId, 'carpet')).rejects.toThrow(
        NotFoundException,
      );
    }
  });
});

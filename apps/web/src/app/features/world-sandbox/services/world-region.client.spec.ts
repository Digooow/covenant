import {
  FIXED_REGION,
  type WorldObjectChange,
  encodeRegionObjects,
  getWorldMapLayout,
} from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  type RegionFetch,
  fetchRegionChanges,
  fetchRegionFiles,
  isFixedRegionEnabled,
} from './world-region.client';

const LAYOUT = getWorldMapLayout('atlas');
const signal = new AbortController().signal;
const change = (objectId: string): WorldObjectChange => ({ objectId, cutAtMs: 1, regrowAtMs: 2 });

describe('world-region.client', () => {
  it('só liga com ?regiao=fixa', () => {
    expect(isFixedRegionEnabled('?regiao=fixa&motor=webgpu')).toBe(true);
    expect(isFixedRegionEnabled('?regiao=outra')).toBe(false);
    expect(isFixedRegionEnabled(undefined)).toBe(false);
  });

  it('baixa a lista e o tapete da região', async () => {
    const objects = encodeRegionObjects(LAYOUT, FIXED_REGION, () => []);
    const fetchFn = vi.fn<RegionFetch>(async (url) =>
      Promise.resolve(
        new Response(url.endsWith('/objects') ? (objects as BodyInit) : new Uint8Array(3)),
      ),
    );
    const files = await fetchRegionFiles(LAYOUT, FIXED_REGION, signal, fetchFn);
    expect(files.objects.header.id).toBe(FIXED_REGION.id);
    expect(files.carpet.byteLength).toBe(3);
  });

  it('falha quando o servidor não entrega', async () => {
    const fetchFn: RegionFetch = () => Promise.resolve(new Response(null, { status: 503 }));
    await expect(fetchRegionFiles(LAYOUT, FIXED_REGION, signal, fetchFn)).rejects.toThrow(
      'http_503',
    );
  });

  it('junta todas as páginas de mudanças e acerta o relógio pelo servidor', async () => {
    const pages = [
      { changes: [change('60:50:1:1')], nextAfter: '60:50:1:1', serverNowMs: Date.now() + 60_000 },
      { changes: [change('60:50:2:2')], nextAfter: null, serverNowMs: Date.now() + 60_000 },
    ];
    const urls: string[] = [];
    const saved = await fetchRegionChanges(FIXED_REGION, signal, (url) => {
      urls.push(url);
      return Promise.resolve(new Response(JSON.stringify(pages[urls.length - 1])));
    });
    expect(saved.changes.map((item) => item.objectId)).toEqual(['60:50:1:1', '60:50:2:2']);
    expect(urls[1]).toContain('after=60%3A50%3A1%3A1');
    expect(saved.clockOffsetMs).toBeGreaterThan(55_000);
  });
});

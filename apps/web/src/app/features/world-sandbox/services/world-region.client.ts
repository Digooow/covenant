import {
  type RegionObjects,
  type WorldMapLayout,
  type WorldObjectChange,
  type WorldObjectChangesPage,
  WorldObjectChangesPageSchema,
  type WorldRegionSpec,
  decodeRegionObjects,
} from '@covenant/shared';

/** Região fixa ligada na barra de endereço: `?regiao=fixa` (desligada, o jogo segue como sempre). */
const REGION_PARAM = { NAME: 'regiao', VALUE: 'fixa' } as const;
const REGION_ENDPOINT = '/api/v1/world/regions';
/** Teto de páginas de mudanças lidas na entrada; o resto chega pelos avisos do servidor. */
const MAX_CHANGE_PAGES = 100;

export type RegionFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface RegionFiles {
  readonly objects: RegionObjects;
  readonly carpet: ArrayBuffer;
}

export interface RegionChanges {
  readonly changes: readonly WorldObjectChange[];
  /** Relógio do servidor menos o do navegador. */
  readonly clockOffsetMs: number;
}

export function isFixedRegionEnabled(search: string | undefined): boolean {
  return new URLSearchParams(search ?? '').get(REGION_PARAM.NAME) === REGION_PARAM.VALUE;
}

async function fetchOk(fetchFn: RegionFetch, url: string, signal: AbortSignal): Promise<Response> {
  const response = await fetchFn(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error(`http_${response.status}`);
  return response;
}

/** A lista é do servidor: sem ele não há região fixa. */
export async function fetchRegionFiles(
  layout: WorldMapLayout,
  region: WorldRegionSpec,
  signal: AbortSignal,
  fetchFn: RegionFetch,
): Promise<RegionFiles> {
  const base = `${REGION_ENDPOINT}/${region.id}`;
  const [objects, carpet] = await Promise.all(
    ['objects', 'carpet'].map(async (name) =>
      (await fetchOk(fetchFn, `${base}/${name}`, signal)).arrayBuffer(),
    ),
  );
  if (!objects || !carpet) throw new Error('regiao_vazia');
  return { objects: decodeRegionObjects(layout, new Uint8Array(objects)), carpet };
}

async function fetchChangesPage(
  region: WorldRegionSpec,
  after: string | null,
  signal: AbortSignal,
  fetchFn: RegionFetch,
): Promise<WorldObjectChangesPage> {
  const query = after ? `?after=${encodeURIComponent(after)}` : '';
  const url = `${REGION_ENDPOINT}/${region.id}/changes${query}`;
  const raw: unknown = await (await fetchOk(fetchFn, url, signal)).json();
  return WorldObjectChangesPageSchema.parse(raw);
}

export async function fetchRegionChanges(
  region: WorldRegionSpec,
  signal: AbortSignal,
  fetchFn: RegionFetch,
): Promise<RegionChanges> {
  const readFrom = async (after: string | null, pagesLeft: number): Promise<RegionChanges> => {
    const page = await fetchChangesPage(region, after, signal, fetchFn);
    const clockOffsetMs = page.serverNowMs - Date.now();
    if (!page.nextAfter || pagesLeft <= 1) return { changes: page.changes, clockOffsetMs };
    const rest = await readFrom(page.nextAfter, pagesLeft - 1);
    return { changes: [...page.changes, ...rest.changes], clockOffsetMs };
  };
  return readFrom(null, MAX_CHANGE_PAGES);
}

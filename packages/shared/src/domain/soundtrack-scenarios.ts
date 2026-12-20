import {
  AMBIENT_MUSIC_ACTIVITY_LABELS,
  type CityId,
  type MusicPool,
  type MusicTrackId,
  type RegionId,
} from '../schemas/audio.schemas';
import type { CharacterOriginKey } from './character-presets';
import {
  PVE_COMBAT_PLAYLIST,
  PVP_COMBAT_PLAYLIST,
  WAR_COMBAT_PLAYLIST,
} from './soundtrack-catalog';
import soundtrackScenariosData from './data/soundtrack-scenarios.data.json';

export interface RegionMusicProfile {
  readonly id: RegionId;
  readonly label: string;
  readonly dawnTrackId: MusicTrackId;
  readonly dayTrackId: MusicTrackId;
  readonly nightTrackId: MusicTrackId;
  readonly originKey: CharacterOriginKey | null;
}

export interface CityMusicProfile {
  readonly id: CityId;
  readonly label: string;
  readonly regionId: RegionId;
  readonly dayTrackId: MusicTrackId;
  readonly nightTrackId: MusicTrackId;
}

export interface ScenarioDefaultSpec {
  readonly key: string;
  readonly label: string;
  readonly kind: 'scenario' | 'event';
  readonly pool: MusicPool;
  readonly summary: string;
  readonly trackIds: readonly MusicTrackId[];
}

const REGION_MUSIC_RAW: readonly string[] = soundtrackScenariosData.regions;

type RegionRow = [RegionId, string, MusicTrackId, MusicTrackId, MusicTrackId, string];

export const REGION_MUSIC_CATALOG: readonly RegionMusicProfile[] = REGION_MUSIC_RAW.map((raw) => {
  const [id, label, dawnTrackId, dayTrackId, nightTrackId, originRaw] = raw.split('|') as RegionRow;
  return {
    id,
    label,
    dawnTrackId,
    dayTrackId,
    nightTrackId,
    originKey: originRaw ? (originRaw as CharacterOriginKey) : null,
  };
});

export const REGION_MUSIC_MAP: Readonly<Record<RegionId, RegionMusicProfile>> = Object.fromEntries(
  REGION_MUSIC_CATALOG.map((region) => [region.id, region]),
) as Readonly<Record<RegionId, RegionMusicProfile>>;

const CITY_MUSIC_RAW: readonly string[] = soundtrackScenariosData.cities;

type CityRow = [CityId, string, RegionId, MusicTrackId, MusicTrackId];

export const CITY_MUSIC_CATALOG: readonly CityMusicProfile[] = CITY_MUSIC_RAW.map((raw) => {
  const [id, label, regionId, dayTrackId, nightTrackId] = raw.split('|') as CityRow;
  return { id, label, regionId, dayTrackId, nightTrackId };
});

export const CITY_MUSIC_MAP: Readonly<Record<CityId, CityMusicProfile>> = Object.fromEntries(
  CITY_MUSIC_CATALOG.map((city) => [city.id, city]),
) as Readonly<Record<CityId, CityMusicProfile>>;

const ORIGIN_TO_REGION: Readonly<Record<CharacterOriginKey, RegionId>> = {
  settler: 'planicie-dos-marcos',
  harbor: 'enseada-da-brisa',
  highlands: 'passo-de-granito',
};

export function resolveOriginRegionId(originKey: CharacterOriginKey): RegionId {
  return ORIGIN_TO_REGION[originKey];
}

const COMBAT_PLAYLISTS: Readonly<Record<string, readonly MusicTrackId[]>> = {
  pve: PVE_COMBAT_PLAYLIST,
  pvp: PVP_COMBAT_PLAYLIST,
  war: WAR_COMBAT_PLAYLIST,
};

function resolveScenarioLabel(rawLabel: string): string {
  if (rawLabel === 'craft') return `Evento · ${AMBIENT_MUSIC_ACTIVITY_LABELS.craft}`;
  if (rawLabel === 'tavern') return `Evento · ${AMBIENT_MUSIC_ACTIVITY_LABELS.tavern}`;
  return rawLabel;
}

const STATIC_SCENARIO_EVENT_ROWS: readonly [
  string,
  string,
  'scenario' | 'event',
  MusicPool,
  string,
  readonly MusicTrackId[],
][] = soundtrackScenariosData.staticRows.map(([key, label, kind, pool, summary, tracks]) => [
  key as string,
  resolveScenarioLabel(label as string),
  kind as 'scenario' | 'event',
  pool as MusicPool,
  summary as string,
  Array.isArray(tracks)
    ? (tracks as readonly MusicTrackId[])
    : (COMBAT_PLAYLISTS[tracks as string] ?? []),
]);

export const SCENARIO_EVENT_CATALOG: readonly ScenarioDefaultSpec[] = [
  ...STATIC_SCENARIO_EVENT_ROWS.slice(0, 2).map(([key, label, kind, pool, summary, trackIds]) => ({
    key,
    label,
    kind,
    pool,
    summary,
    trackIds,
  })),
  ...REGION_MUSIC_CATALOG.map((region) => ({
    key: `region:${region.id}`,
    label: `Região · ${region.label}`,
    kind: 'scenario' as const,
    pool: 'chilling' as const,
    summary: 'Alvorada, dia e vigília noturna exclusivos desta região.',
    trackIds: [region.dawnTrackId, region.dayTrackId, region.nightTrackId],
  })),
  ...CITY_MUSIC_CATALOG.map((city) => ({
    key: `city:${city.id}`,
    label: `Cidade · ${city.label}`,
    kind: 'scenario' as const,
    pool: 'chilling' as const,
    summary: 'Rotina diurna e atmosfera noturna próprias da cidadela.',
    trackIds: [city.dayTrackId, city.nightTrackId],
  })),
  ...STATIC_SCENARIO_EVENT_ROWS.slice(2).map(([key, label, kind, pool, summary, trackIds]) => ({
    key,
    label,
    kind,
    pool,
    summary,
    trackIds,
  })),
];

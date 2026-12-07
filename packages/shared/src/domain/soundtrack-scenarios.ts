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

const REGION_MUSIC_RAW: readonly string[] = [
  'planicie-dos-marcos|Planície dos Marcos|carpenters-afternoon|meadow-morning|kingdom-silent-vigil|settler',
  'enseada-da-brisa|Enseada da Brisa|sunlight-loom|midday-veranda|kingdom-silent-vigil|harbor',
  'passo-de-granito|Passo de Granito|hearth-and-hammer|iron-and-willow|fallen-flute|highlands',
  'vale-de-aurel|Vale de Aurel|bottled-sunlight|paz-do-campo|fallen-flute|',
  'subsolo-cavernas|Galerias Subterrâneas|weight-of-ore|weight-of-ore|apothecarys-table|',
];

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

const CITY_MUSIC_RAW: readonly string[] = [
  'porto-alvor|Porto Alvor|enseada-da-brisa|city-orchard-bells|merchants-midnight-shelf',
  'cidadela-costeira|Cidadela Costeira|enseada-da-brisa|cobblestone-mornings|kingdom-silent-vigil',
  'cidadela-do-pacto|Cidadela do Pacto|vale-de-aurel|village-well|fallen-flute',
  'bastiao-serrano|Bastião Serrano|passo-de-granito|hearth-and-hammer|iron-and-ember',
];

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

const STATIC_SCENARIO_EVENT_ROWS: readonly [
  string,
  string,
  'scenario' | 'event',
  MusicPool,
  string,
  readonly MusicTrackId[],
][] = [
  [
    'title',
    'Tela Inicial',
    'scenario',
    'chilling',
    'Tema solene ao iniciar o Covenant.',
    ['title-theme'],
  ],
  [
    'hub-studio',
    'Portal, Hub & Estúdio 3D',
    'scenario',
    'chilling',
    'Ambientação contemplativa para navegação e criação 3D.',
    ['hub-ascent'],
  ],
  [
    'event:craft',
    `Evento · ${AMBIENT_MUSIC_ACTIVITY_LABELS.craft}`,
    'event',
    'chilling',
    'Substitui o fundo do mapa durante coleta, costura, forja ou fazenda.',
    ['sunlight-loom', 'carpenters-afternoon', 'hearth-and-hammer', 'measured-glass-root'],
  ],
  [
    'event:tavern',
    `Evento · ${AMBIENT_MUSIC_ACTIVITY_LABELS.tavern}`,
    'event',
    'chilling',
    'Entra no lugar do mapa ao visitar taverna ou salão festivo.',
    ['copper-and-clove', 'veste-grise', 'sabado-de-zoeira'],
  ],
  [
    'event:war-prep',
    'Evento · Tela de Espera, Aventura & Preparação para Guerra',
    'event',
    'chilling',
    'Crescendo gradual fora do combate ativo para telas de espera, aventura e lobby antes de guerras ou eventos.',
    ['blade-threshold'],
  ],
  [
    'event:pve',
    'Evento · Combate PvE & Arena',
    'event',
    'battle',
    'Substitui o cenário pacífico no instante em que o combate inicia.',
    PVE_COMBAT_PLAYLIST,
  ],
  [
    'event:pvp',
    'Evento · Duelo & Emboscada PvP',
    'event',
    'battle',
    'Prioridade alta ao enfrentar outro jogador.',
    PVP_COMBAT_PLAYLIST,
  ],
  [
    'event:war',
    'Evento · Guerra de Guildas & Cerco',
    'event',
    'battle',
    'Domina toda a trilha sonora durante cercos e guerras declaradas.',
    WAR_COMBAT_PLAYLIST,
  ],
];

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

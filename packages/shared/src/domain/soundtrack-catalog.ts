import type { CharacterOriginKey } from './character-presets';
import type {
  CityId,
  GameMusicState,
  MusicCategory,
  MusicTrackId,
  RegionId,
} from '../schemas/audio.schemas';

export interface MusicTrackSpec {
  readonly id: MusicTrackId;
  readonly title: string;
  readonly category: MusicCategory;
  readonly assetPath: string;
  readonly loop: boolean;
  readonly gain: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly urgentInterrupt: boolean;
  readonly mood: string;
}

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

const MUSIC_TRACK_RAW: readonly string[] = [
  'title-theme|Theme da Tela Inicial|screen|mus_screen_title-theme.mp3|1.0|900|700|0|Tema épico de abertura para a tela inicial.',
  'hub-ascent|Prelude to the Ascent|hub|mus_hub_prelude-to-the-ascent.mp3|0.9|950|800|0|Tema contemplativo para Portal, Estúdio e passos serranos.',
  'meadow-morning|Morning in the High Meadow|region|mus_region_morning-in-the-high-meadow.mp3|0.88|1100|900|0|Exploração diurna na região inicial e vales abertos.',
  'rising-sun-oaths|Oaths of the Rising Sun|region|mus_region_oaths-of-the-rising-sun.mp3|0.9|1050|850|0|Amanhecer dourado e rotas costeiras de dia.',
  'city-orchard-bells|Bells at the Orchard Gate|city|mus_city_bells-at-the-orchard-gate.mp3|0.88|1000|850|0|Cotidiano vivo das cidades e mercados durante o dia.',
  'kingdom-silent-vigil|A Kingdom Silent Vigil|night|mus_night_a-kingdoms-silent-vigil.mp3|0.86|1200|1000|0|Vigília noturna em cidades e regiões pacificadas.',
  'fallen-flute|Flute Among the Fallen|night|mus_night_flute-among-the-fallen.mp3|0.88|1150|950|0|Noite em ermos, cidadela sombria e galerias subterrâneas.',
  'blade-threshold|A Blade Upon the Threshold|pvp|mus_combat_a-blade-upon-the-threshold.mp3|0.96|260|450|1|Tensão imediata de PvP, duelo e ataque de outros jogadores.',
  'iron-crown-vow|Vow of the Iron Crown|war|mus_war_vow-of-the-iron-crown.mp3|1.0|240|500|1|Marcha épica para guerras entre guildas, cercos e batalhas campais.',
];

type TrackRow = [
  MusicTrackId,
  string,
  MusicCategory,
  string,
  string,
  string,
  string,
  string,
  string,
];

export const MUSIC_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACK_RAW.map((raw) => {
  const [id, title, category, fileName, gain, fadeInMs, fadeOutMs, urgentFlag, mood] = raw.split(
    '|',
  ) as TrackRow;
  return {
    id,
    title,
    category,
    assetPath: `/assets/game/audio/${fileName}`,
    loop: true,
    gain: Number(gain),
    fadeInMs: Number(fadeInMs),
    fadeOutMs: Number(fadeOutMs),
    urgentInterrupt: urgentFlag === '1',
    mood,
  };
});

export const MUSIC_TRACK_MAP: Readonly<Record<MusicTrackId, MusicTrackSpec>> = Object.fromEntries(
  MUSIC_TRACKS.map((track) => [track.id, track]),
) as Readonly<Record<MusicTrackId, MusicTrackSpec>>;

const REGION_MUSIC_RAW: readonly string[] = [
  'planicie-dos-marcos|Planície dos Marcos|rising-sun-oaths|meadow-morning|kingdom-silent-vigil|settler',
  'enseada-da-brisa|Enseada da Brisa|rising-sun-oaths|rising-sun-oaths|kingdom-silent-vigil|harbor',
  'passo-de-granito|Passo de Granito|hub-ascent|hub-ascent|fallen-flute|highlands',
  'vale-de-aurel|Vale de Aurel|rising-sun-oaths|meadow-morning|fallen-flute|',
  'subsolo-cavernas|Galerias Subterrâneas|fallen-flute|fallen-flute|fallen-flute|',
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
  'porto-alvor|Porto Alvor|enseada-da-brisa|city-orchard-bells|kingdom-silent-vigil',
  'cidadela-costeira|Cidadela Costeira|enseada-da-brisa|rising-sun-oaths|kingdom-silent-vigil',
  'cidadela-do-pacto|Cidadela do Pacto|vale-de-aurel|city-orchard-bells|fallen-flute',
  'bastiao-serrano|Bastião Serrano|passo-de-granito|hub-ascent|kingdom-silent-vigil',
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

export const INITIAL_GAME_MUSIC_STATE: GameMusicState = {
  screen: 'title',
  timeOfDay: 'day',
  regionId: 'planicie-dos-marcos',
  cityId: null,
  originPreviewKey: null,
  combatState: 'none',
  warActive: false,
  underAttackByPlayer: false,
  inSubterraneanLayer: false,
  activeWarZone: null,
  lastAttackerName: null,
};

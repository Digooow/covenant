import type { CharacterOriginKey } from './character-presets';
import type {
  CityId,
  GameMusicState,
  MusicCategory,
  MusicEndBehavior,
  MusicTrackId,
  RegionId,
} from '../schemas/audio.schemas';

export interface MusicTrackSpec {
  readonly id: MusicTrackId;
  readonly title: string;
  readonly category: MusicCategory;
  readonly assetPath: string;
  readonly endBehavior: MusicEndBehavior;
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
  'title-theme|Theme da Tela Inicial|screen|mus_screen_title-theme.mp3|repeat|1.0|900|700|0|Tema épico de abertura para a tela inicial.',
  'hub-ascent|Prelude to the Ascent|hub|mus_hub_prelude-to-the-ascent.mp3|repeat|0.9|950|800|0|Tema contemplativo para Portal, Estúdio e passos serranos.',
  'meadow-morning|Morning in the High Meadow|region|mus_region_morning-in-the-high-meadow.mp3|repeat|0.88|1100|900|0|Exploração diurna na região inicial e vales abertos.',
  'paz-do-campo|A Paz do Campo|region|mus_region_a-paz-do-campo.mp3|repeat|0.88|1100|900|0|Campos abertos e calmaria rural no Vale de Aurel.',
  'iron-and-willow|Iron and Willow|region|mus_region_iron-and-willow.mp3|repeat|0.88|1100|900|0|Trilhas serranas entre rocha e salgueiros.',
  'running-out-of-road|Running Out of Road|region|mus_combat_running-out-of-road.mp3|repeat|0.88|1100|900|0|Estradas tranquilas, viagens rurais e fazendas abertas.',
  'march-unyielding|March of the Unyielding|region|mus_war_march-of-the-unyielding.mp3|repeat|0.88|1100|900|0|Marcha heroica luminosa para expedições e grandes travessias regionais.',
  'rising-sun-oaths|Oaths of the Rising Sun|region|mus_region_oaths-of-the-rising-sun.mp3|repeat|0.9|1050|850|0|Amanhecer dourado e rotas costeiras de dia.',
  'ultimate-call|Answering the Ultimate Call|region|mus_war_answering-the-ultimate-call.mp3|repeat|0.88|1050|850|0|Partida de aventura animada pelas fronteiras e rotas livres.',
  'city-orchard-bells|Bells at the Orchard Gate|city|mus_city_bells-at-the-orchard-gate.mp3|repeat|0.88|1000|850|0|Cotidiano vivo das cidades e mercados durante o dia.',
  'blade-threshold|A Blade Upon the Threshold|city|mus_combat_a-blade-upon-the-threshold.mp3|repeat|0.88|1000|850|0|Tema orquestral acolhedor para cidadelas e praças durante o dia.',
  'village-market-stroll|Village Market Stroll|city|mus_city_village-market-stroll.mp3|repeat|0.88|1000|850|0|Passeio por feiras e bancas de vilarejo.',
  'village-well|The Village Well|city|mus_city_the-village-well.mp3|repeat|0.88|1000|850|0|Praça central e o poço da vila.',
  'cobblestone-mornings|Cobblestone Mornings|city|mus_city_cobblestone-mornings.mp3|repeat|0.88|1000|850|0|Manhãs de rua de pedra nas cidadelas.',
  'midday-veranda|Midday Veranda|city|mus_city_midday-veranda.mp3|repeat|0.88|1000|850|0|Varandas ensolaradas ao meio-dia.',
  'kingdom-silent-vigil|A Kingdom Silent Vigil|night|mus_night_a-kingdoms-silent-vigil.mp3|repeat|0.86|1200|1000|0|Vigília noturna em cidades e regiões pacificadas.',
  'fallen-flute|Flute Among the Fallen|night|mus_night_flute-among-the-fallen.mp3|repeat|0.88|1150|950|0|Noite solene em ermos e muralhas sob vigília.',
  "merchants-midnight-shelf|The Merchant's Midnight Shelf|night|mus_night_the-merchants-midnight-shelf.mp3|repeat|0.86|1200|1000|0|Lojas à luz de vela depois do anoitecer.",
  'decree-of-stone|Decree of Stone|underworld|mus_war_decree-of-stone.mp3|repeat|0.9|1150|950|0|Tambores graves e ecos profundos para galerias subterrâneas e cavernas de pedra.',
  'weight-of-ore|Weight of Ore|underworld|mus_craft_weight-of-ore.mp3|repeat|0.9|1150|950|0|Veios profundos, minas escuras e ecos cavernosos do subsolo.',
  'claim-the-throne|Claim the Throne|underworld|mus_war_claim-the-throne.mp3|repeat|0.94|850|750|0|Trilha intensa das profundezas e abismos do inferno.',
  'iron-bites-dark|Iron Bites the Dark|underworld|mus_combat_iron-bites-the-dark.mp3|repeat|0.94|850|750|0|Metal sombrio para incursões nas profundezas do submundo e do inferno.',
  'bottled-sunlight|Bottled Sunlight|craft|mus_craft_bottled-sunlight.mp3|repeat|0.86|1000|850|0|Destilaria e poções luminosas.',
  'hearth-and-hammer|Hearth and Hammer|craft|mus_craft_hearth-and-hammer.mp3|repeat|0.88|1000|850|0|Forja aquecida e martelos no Bastião Serrano.',
  'iron-and-ember|Iron and Ember|craft|mus_craft_iron-and-ember.mp3|repeat|0.88|1000|850|0|Brasas, chuva e bigorna na oficina noturna.',
  'measured-glass-root|Measured Glass and Root|craft|mus_craft_measured-glass-and-root.mp3|repeat|0.86|1000|850|0|Bancada de vidraria e raízes medicinais.',
  'sunlight-loom|Sunlight on the Loom|craft|mus_craft_sunlight-on-the-loom.mp3|repeat|0.86|1000|850|0|Tecelagem tranquila sob a luz do dia.',
  'temper-and-quench|Temper and Quench|craft|mus_craft_temper-and-quench.mp3|repeat|0.88|1000|850|0|Têmpera de lâminas e vapor de forja.',
  "alchemists-counting-room|The Alchemist's Counting Room|craft|mus_craft_the-alchemists-counting-room.mp3|repeat|0.86|1000|850|0|Gabinete do alquimista e suas contas.",
  "carpenters-afternoon|The Carpenter's Afternoon|craft|mus_craft_the-carpenters-afternoon.mp3|repeat|0.86|1000|850|0|Tarde de marcenaria e serragem.",
  'sabado-de-zoeira|Sábado de Zoeira|tavern|mus_tavern_sabado-de-zoeira.mp3|repeat|0.88|900|800|0|Festa animada de taverna no fim de semana.',
  'veste-grise|Sous la veste grise|tavern|mus_night_sous-la-veste-grise.mp3|repeat|0.88|900|800|0|Synth-pop animada para noite de festa e pistas de taverna.',
  'copper-and-clove|Copper and Clove|tavern|mus_city_copper-and-clove.mp3|repeat|0.88|900|800|0|Dança festiva celta de taverna com acordeão, palmas e brindes.',
  "apothecarys-table|The Apothecary's Table|tavern|mus_craft_the-apothecarys-table.mp3|repeat|0.88|900|800|0|Batida eletrônica synth-pop festiva para salões e festas noturnas.",
  'gods-complain|Where the Gods Complain|pvp|mus_tavern_where-the-gods-complain.mp3|advance|0.96|260|450|1|Metalcore agressivo para duelos PvP, emboscadas e combate direto.',
  'covenant-reigns|Covenant Reigns|pvp|mus_war_covenant-reigns.mp3|advance|0.94|300|450|1|Rock eletrônico de arena para confrontos PvP e combates táticos.',
  'iron-crown-vow|Vow of the Iron Crown|war|mus_war_vow-of-the-iron-crown.mp3|advance|1.0|240|500|1|Marcha épica para guerras entre guildas, cercos e batalhas campais.',
  'claim-the-crown|Claim the Crown|war|mus_war_claim-the-crown.mp3|advance|0.96|260|500|1|Disputa pela coroa entre guildas.',
  'iron-siege-decree|Iron Siege Decree|war|mus_war_iron-siege-decree.mp3|advance|0.96|260|500|1|Cerco a muralhas e portões.',
];

type TrackRow = [
  MusicTrackId,
  string,
  MusicCategory,
  string,
  MusicEndBehavior,
  string,
  string,
  string,
  string,
  string,
];

export const MUSIC_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACK_RAW.map((raw) => {
  const [id, title, category, fileName, endBehavior, gain, fadeInMs, fadeOutMs, urgentFlag, mood] =
    raw.split('|') as TrackRow;
  return {
    id,
    title,
    category,
    assetPath: `/assets/game/audio/${fileName}`,
    endBehavior,
    loop: endBehavior === 'repeat',
    gain: Number(gain),
    fadeInMs: Number(fadeInMs),
    fadeOutMs: Number(fadeOutMs),
    urgentInterrupt: urgentFlag === '1',
    mood,
  };
});

/** Playlists ordenadas para troca contínua automática quando a faixa atual termina em combate ou guerra. */
export const PVP_COMBAT_PLAYLIST: readonly MusicTrackId[] = ['gods-complain', 'covenant-reigns'];

export const PVE_COMBAT_PLAYLIST: readonly MusicTrackId[] = ['covenant-reigns', 'gods-complain'];

export const WAR_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'iron-crown-vow',
  'claim-the-crown',
  'iron-siege-decree',
];

export const MUSIC_TRACK_MAP: Readonly<Record<MusicTrackId, MusicTrackSpec>> = Object.fromEntries(
  MUSIC_TRACKS.map((track) => [track.id, track]),
) as Readonly<Record<MusicTrackId, MusicTrackSpec>>;

const REGION_MUSIC_RAW: readonly string[] = [
  'planicie-dos-marcos|Planície dos Marcos|running-out-of-road|meadow-morning|kingdom-silent-vigil|settler',
  'enseada-da-brisa|Enseada da Brisa|sunlight-loom|rising-sun-oaths|kingdom-silent-vigil|harbor',
  'passo-de-granito|Passo de Granito|march-unyielding|iron-and-willow|fallen-flute|highlands',
  'vale-de-aurel|Vale de Aurel|ultimate-call|paz-do-campo|fallen-flute|',
  'subsolo-cavernas|Galerias Subterrâneas|weight-of-ore|decree-of-stone|claim-the-throne|',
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
  'cidadela-do-pacto|Cidadela do Pacto|vale-de-aurel|blade-threshold|fallen-flute',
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
  combatTrackIndex: 0,
};

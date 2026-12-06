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
  'rising-sun-oaths|Oaths of the Rising Sun|region|mus_region_oaths-of-the-rising-sun.mp3|repeat|0.9|1050|850|0|Amanhecer dourado e rotas costeiras de dia.',
  'city-orchard-bells|Bells at the Orchard Gate|city|mus_city_bells-at-the-orchard-gate.mp3|repeat|0.88|1000|850|0|Cotidiano vivo das cidades e mercados durante o dia.',
  'kingdom-silent-vigil|A Kingdom Silent Vigil|night|mus_night_a-kingdoms-silent-vigil.mp3|repeat|0.86|1200|1000|0|Vigília noturna em cidades e regiões pacificadas.',
  'fallen-flute|Flute Among the Fallen|night|mus_night_flute-among-the-fallen.mp3|repeat|0.88|1150|950|0|Noite em ermos, cidadela sombria e galerias subterrâneas.',
  'blade-threshold|A Blade Upon the Threshold|pvp|mus_combat_a-blade-upon-the-threshold.mp3|advance|0.96|260|450|1|Tensão imediata de PvP, duelo e ataque de outros jogadores.',
  'iron-crown-vow|Vow of the Iron Crown|war|mus_war_vow-of-the-iron-crown.mp3|advance|1.0|240|500|1|Marcha épica para guerras entre guildas, cercos e batalhas campais.',
  'paz-do-campo|A Paz do Campo|region|mus_region_a-paz-do-campo.mp3|repeat|0.88|1100|900|0|Campos abertos e calmaria rural no Vale de Aurel.',
  'iron-and-willow|Iron and Willow|region|mus_region_iron-and-willow.mp3|repeat|0.88|1100|900|0|Trilhas serranas entre rocha e salgueiros.',
  'cobblestone-mornings|Cobblestone Mornings|city|mus_city_cobblestone-mornings.mp3|repeat|0.88|1000|850|0|Manhãs de rua de pedra nas cidadelas.',
  'village-market-stroll|Village Market Stroll|city|mus_city_village-market-stroll.mp3|repeat|0.88|1000|850|0|Passeio por feiras e bancas de vilarejo.',
  'village-well|The Village Well|city|mus_city_the-village-well.mp3|repeat|0.88|1000|850|0|Praça central e o poço da vila.',
  'midday-veranda|Midday Veranda|city|mus_city_midday-veranda.mp3|repeat|0.88|1000|850|0|Varandas ensolaradas ao meio-dia.',
  'copper-and-clove|Copper and Clove|city|mus_city_copper-and-clove.mp3|repeat|0.88|1000|850|0|Mercado de especiarias e ofícios de cobre.',
  "merchants-midnight-shelf|The Merchant's Midnight Shelf|night|mus_night_the-merchants-midnight-shelf.mp3|repeat|0.86|1200|1000|0|Lojas à luz de vela depois do anoitecer.",
  'midnight-airlock|Midnight at the Airlock|night|mus_night_midnight-at-the-airlock.mp3|repeat|0.86|1200|1000|0|Vigília silenciosa nas comportas e portões.',
  'veste-grise|Sous la veste grise|night|mus_night_sous-la-veste-grise.mp3|repeat|0.86|1200|1000|0|Noite melancólica sob mantos cinzentos.',
  'bottled-sunlight|Bottled Sunlight|craft|mus_craft_bottled-sunlight.mp3|repeat|0.86|1000|850|0|Destilaria e poções luminosas.',
  'hearth-and-hammer|Hearth and Hammer|craft|mus_craft_hearth-and-hammer.mp3|repeat|0.88|1000|850|0|Forja aquecida e martelos no Bastião Serrano.',
  'iron-and-ember|Iron and Ember|craft|mus_craft_iron-and-ember.mp3|repeat|0.88|1000|850|0|Brasas e ferro em brasa na oficina.',
  'measured-glass-root|Measured Glass and Root|craft|mus_craft_measured-glass-and-root.mp3|repeat|0.86|1000|850|0|Bancada de vidraria e raízes medicinais.',
  'sunlight-loom|Sunlight on the Loom|craft|mus_craft_sunlight-on-the-loom.mp3|repeat|0.86|1000|850|0|Tecelagem tranquila sob a luz do dia.',
  'temper-and-quench|Temper and Quench|craft|mus_craft_temper-and-quench.mp3|repeat|0.88|1000|850|0|Têmpera de lâminas e vapor de forja.',
  "alchemists-counting-room|The Alchemist's Counting Room|craft|mus_craft_the-alchemists-counting-room.mp3|repeat|0.86|1000|850|0|Gabinete do alquimista e suas contas.",
  "apothecarys-table|The Apothecary's Table|craft|mus_craft_the-apothecarys-table.mp3|repeat|0.86|1000|850|0|Mesa do boticário e ervas secas.",
  "carpenters-afternoon|The Carpenter's Afternoon|craft|mus_craft_the-carpenters-afternoon.mp3|repeat|0.86|1000|850|0|Tarde de marcenaria e serragem.",
  'weight-of-ore|Weight of Ore|craft|mus_craft_weight-of-ore.mp3|repeat|0.88|1000|850|0|Mineração e o peso do minério.',
  'sabado-de-zoeira|Sábado de Zoeira|tavern|mus_tavern_sabado-de-zoeira.mp3|repeat|0.88|900|800|0|Festa animada de taverna no fim de semana.',
  'gods-complain|Where the Gods Complain|tavern|mus_tavern_where-the-gods-complain.mp3|repeat|0.88|900|800|0|Taverna barulhenta de lendas e reclamações divinas.',
  'iron-bites-dark|Iron Bites the Dark|pvp|mus_combat_iron-bites-the-dark.mp3|advance|0.94|300|450|1|Combate tático contra criaturas e arena PvE.',
  'running-out-of-road|Running Out of Road|pvp|mus_combat_running-out-of-road.mp3|advance|0.94|300|450|1|Perseguição e fuga em alta tensão.',
  'ultimate-call|Answering the Ultimate Call|war|mus_war_answering-the-ultimate-call.mp3|advance|0.96|260|500|1|Chamado final às armas.',
  'claim-the-crown|Claim the Crown|war|mus_war_claim-the-crown.mp3|advance|0.96|260|500|1|Disputa pela coroa entre guildas.',
  'claim-the-throne|Claim the Throne|war|mus_war_claim-the-throne.mp3|advance|0.96|260|500|1|Assalto final ao trono.',
  'covenant-reigns|Covenant Reigns|war|mus_war_covenant-reigns.mp3|advance|0.96|260|500|1|Hino triunfal do Pacto.',
  'decree-of-stone|Decree of Stone|war|mus_war_decree-of-stone.mp3|advance|0.96|260|500|1|Decreto de guerra gravado em pedra.',
  'iron-fist-covenant|Iron Fist Covenant|war|mus_war_iron-fist-covenant.mp3|advance|0.96|260|500|1|Ofensiva de punho de ferro.',
  'iron-siege-decree|Iron Siege Decree|war|mus_war_iron-siege-decree.mp3|advance|0.96|260|500|1|Cerco a muralhas e portões.',
  'march-unyielding|March of the Unyielding|war|mus_war_march-of-the-unyielding.mp3|advance|0.96|260|500|1|Marcha dos inabaláveis rumo ao front.',
  'steel-sky-siege|Steel Sky Siege|war|mus_war_steel-sky-siege.mp3|advance|0.96|260|500|1|Cerco sob um céu de aço.',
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
export const PVP_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'blade-threshold',
  'running-out-of-road',
  'iron-bites-dark',
];

export const PVE_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'iron-bites-dark',
  'blade-threshold',
  'running-out-of-road',
];

export const WAR_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'iron-crown-vow',
  'ultimate-call',
  'claim-the-crown',
  'claim-the-throne',
  'covenant-reigns',
  'decree-of-stone',
  'iron-fist-covenant',
  'iron-siege-decree',
  'march-unyielding',
  'steel-sky-siege',
];

export const MUSIC_TRACK_MAP: Readonly<Record<MusicTrackId, MusicTrackSpec>> = Object.fromEntries(
  MUSIC_TRACKS.map((track) => [track.id, track]),
) as Readonly<Record<MusicTrackId, MusicTrackSpec>>;

const REGION_MUSIC_RAW: readonly string[] = [
  'planicie-dos-marcos|Planície dos Marcos|rising-sun-oaths|meadow-morning|kingdom-silent-vigil|settler',
  'enseada-da-brisa|Enseada da Brisa|rising-sun-oaths|rising-sun-oaths|kingdom-silent-vigil|harbor',
  'passo-de-granito|Passo de Granito|hub-ascent|iron-and-willow|fallen-flute|highlands',
  'vale-de-aurel|Vale de Aurel|rising-sun-oaths|paz-do-campo|fallen-flute|',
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
  'porto-alvor|Porto Alvor|enseada-da-brisa|city-orchard-bells|merchants-midnight-shelf',
  'cidadela-costeira|Cidadela Costeira|enseada-da-brisa|cobblestone-mornings|kingdom-silent-vigil',
  'cidadela-do-pacto|Cidadela do Pacto|vale-de-aurel|village-market-stroll|fallen-flute',
  'bastiao-serrano|Bastião Serrano|passo-de-granito|hearth-and-hammer|midnight-airlock',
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

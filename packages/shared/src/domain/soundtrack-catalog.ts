import {
  type AmbientMusicActivity,
  DEFAULT_MUSIC_END_BEHAVIOR,
  type GameMusicState,
  MUSIC_CATEGORY_POOL,
  MUSIC_SUBCATEGORY_CATEGORY,
  type MusicCategory,
  type MusicEndBehavior,
  type MusicEnergyTier,
  type MusicPool,
  type MusicSubcategory,
  type MusicTrackId,
  type PlayerMusicPreferences,
} from '../schemas/audio.schemas';

export interface MusicTrackSpec {
  readonly id: MusicTrackId;
  readonly title: string;
  readonly category: MusicCategory;
  readonly subcategory: MusicSubcategory;
  readonly pool: MusicPool;
  readonly energyTier: MusicEnergyTier;
  readonly assetPath: string;
  readonly endBehavior: MusicEndBehavior;
  readonly loop: boolean;
  readonly gain: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly urgentInterrupt: boolean;
  readonly mood: string;
}

const MUSIC_TRACK_RAW: readonly string[] = [
  'title-theme|Theme da Tela Inicial|abertura-epica|calm|mus_screen_title-theme.mp3|repeat|1.0|900|700|0|Tema épico solene de abertura para a tela inicial.',
  'hub-ascent|Prelude to the Ascent|santuario-estudio|calm|mus_hub_prelude-to-the-ascent.mp3|repeat|0.9|950|800|0|Tema contemplativo para Portal, Hub e Estúdio 3D.',
  'meadow-morning|Morning in the High Meadow|campos-serenos|calm|mus_region_morning-in-the-high-meadow.mp3|repeat|0.88|1100|900|0|Flauta e harpa campestres para planícies e caminhos abertos.',
  'iron-and-willow|Iron and Willow|trilha-celtica|energetic|mus_region_iron-and-willow.mp3|repeat|0.88|1100|900|0|Folk céltico animado para estradas e trilhas serranas.',
  'city-orchard-bells|Bells at the Orchard Gate|vilas-tradicionais|calm|mus_city_bells-at-the-orchard-gate.mp3|repeat|0.88|1000|850|0|Sinos, alaúde e dança leve nas portas da cidade.',
  'village-well|The Village Well|vilas-tradicionais|calm|mus_city_the-village-well.mp3|repeat|0.88|1000|850|0|Acústico sereno de vila para cidadelas e praças tranquilas.',
  'village-market-stroll|Village Market Stroll|mercados-bazar|energetic|mus_city_village-market-stroll.mp3|repeat|0.88|1000|850|0|Marimba e balanço solar para passeios em feiras e docas.',
  'temper-and-quench|Temper and Quench|mercados-bazar|energetic|mus_craft_temper-and-quench.mp3|repeat|0.88|1000|850|0|Alaúde árabe e darbuka em ritmo vivo de bazar e oficina.',
  'kingdom-silent-vigil|A Kingdom Silent Vigil|vigilia-noturna|calm|mus_night_a-kingdoms-silent-vigil.mp3|repeat|0.86|1200|1000|0|Cordas contemplativas de vigília noturna pacificada.',
  'fallen-flute|Flute Among the Fallen|vigilia-noturna|calm|mus_night_flute-among-the-fallen.mp3|repeat|0.88|1150|950|0|Flauta solitária melancólica para noites em ruínas e ermos.',
  'weight-of-ore|Weight of Ore|cavernas-sombrias|calm|mus_craft_weight-of-ore.mp3|repeat|0.9|1150|950|0|Câmara orquestral sombria de violoncelo e duduk em cavernas profundas.',
  'hearth-and-hammer|Hearth and Hammer|forja-alquimia|calm|mus_craft_hearth-and-hammer.mp3|repeat|0.88|1000|850|0|Som de bigorna e downtempo calmo com violão e vibrafone.',
  'measured-glass-root|Measured Glass and Root|forja-alquimia|calm|mus_craft_measured-glass-and-root.mp3|repeat|0.86|1000|850|0|Bossa-jazz leve para bancada de alquimia e poções.',
  "alchemists-counting-room|The Alchemist's Counting Room|forja-alquimia|calm|mus_craft_the-alchemists-counting-room.mp3|repeat|0.86|1000|850|0|Marimba e sinos acústicos leves para estudo e laboratório.",
  'sunlight-loom|Sunlight on the Loom|fazenda-solar|energetic|mus_craft_sunlight-on-the-loom.mp3|repeat|0.86|1000|850|0|Harpa, passarinhos e pop solar animado para fazenda e coleta.',
  "carpenters-afternoon|The Carpenter's Afternoon|fazenda-solar|energetic|mus_craft_the-carpenters-afternoon.mp3|repeat|0.86|1000|850|0|Indie folk-pop alegre com percussão de madeira para ofício e colheita.",
  'copper-and-clove|Copper and Clove|brinde-celtico|energetic|mus_city_copper-and-clove.mp3|repeat|0.88|900|800|0|Reel céltico acelerado de violino e flauta em salão de taverna.',
  'sabado-de-zoeira|Sábado de Zoeira|pista-festa|energetic|mus_tavern_sabado-de-zoeira.mp3|repeat|0.88|900|800|0|Easter-egg eurodance festivo brasileiro para taverna de fim de semana.',
  'veste-grise|Sous la veste grise|pista-festa|energetic|mus_night_sous-la-veste-grise.mp3|repeat|0.88|900|800|0|Synth-pop francês dançante para noites animadas e festa.',
  'paz-do-campo|A Paz do Campo|lofi-lounge|calm|mus_region_a-paz-do-campo.mp3|repeat|0.88|1100|900|0|Lo-fi R&B relaxante em português para campos tranquilos e pausa.',
  'cobblestone-mornings|Cobblestone Mornings|lofi-lounge|calm|mus_city_cobblestone-mornings.mp3|repeat|0.88|1000|850|0|Chillhop R&B urbano suave para manhãs na cidade.',
  'midday-veranda|Midday Veranda|lofi-lounge|calm|mus_city_midday-veranda.mp3|repeat|0.88|1000|850|0|Bossa-lounge solar relaxante para varandas e portos ao meio-dia.',
  "merchants-midnight-shelf|The Merchant's Midnight Shelf|lofi-lounge|calm|mus_night_the-merchants-midnight-shelf.mp3|repeat|0.86|1200|1000|0|Lo-fi jazz-hop noturno aconchegante para mercados à noite.",
  'bottled-sunlight|Bottled Sunlight|lofi-lounge|calm|mus_craft_bottled-sunlight.mp3|repeat|0.86|1000|850|0|Piano e chillhop acolhedor com arranjo quente de cordas.',
  "apothecarys-table|The Apothecary's Table|synth-trap-foco|calm|mus_craft_the-apothecarys-table.mp3|repeat|0.88|900|800|0|Dream synthwave atmosférico para concentração e viagens noturnas.",
  'iron-and-ember|Iron and Ember|synth-trap-foco|energetic|mus_craft_iron-and-ember.mp3|repeat|0.88|1000|850|0|Trap atmosférico com subgrave 808 e maré sonora para foco noturno.',
  'blade-threshold|A Blade Upon the Threshold|combate-orquestral|intense|mus_combat_a-blade-upon-the-threshold.mp3|advance|0.94|280|450|1|Batalha orquestral heroica para encontros PvE e confrontos épicos.',
  'rising-sun-oaths|Oaths of the Rising Sun|anime-power-action|intense|mus_region_oaths-of-the-rising-sun.mp3|advance|0.94|280|450|1|J-rock enérgico de ação anime para combates e duelos rápidos.',
  'ultimate-call|Answering the Ultimate Call|anime-power-action|intense|mus_war_answering-the-ultimate-call.mp3|advance|0.94|280|450|1|Power-pop rock heroico para batalhas de grupo e viradas épicas.',
  'gods-complain|Where the Gods Complain|arena-nu-metal|intense|mus_tavern_where-the-gods-complain.mp3|advance|0.96|260|450|1|Metalcore agressivo para emboscadas PvP e confrontos diretos.',
  'covenant-reigns|Covenant Reigns|arena-nu-metal|intense|mus_war_covenant-reigns.mp3|advance|0.94|300|450|1|Nu-metal e rap-rock de arena para duelos PvP e combate tático.',
  'iron-bites-dark|Iron Bites the Dark|arena-nu-metal|intense|mus_combat_iron-bites-the-dark.mp3|advance|0.95|260|450|1|Metalcore sinfônico sombrio para chefes, masmorras e lutas intensas.',
  'march-unyielding|March of the Unyielding|marcha-cerco|intense|mus_war_march-of-the-unyielding.mp3|advance|0.96|260|500|1|Marcha orquestral épica com metais e coro triunfante de guerra.',
  'decree-of-stone|Decree of Stone|marcha-cerco|intense|mus_war_decree-of-stone.mp3|advance|0.96|260|500|1|Tema cinematográfico épico com coro marcial e tambores de cerco.',
  'iron-crown-vow|Vow of the Iron Crown|hinos-metal-guerra|intense|mus_war_vow-of-the-iron-crown.mp3|advance|1.0|240|500|1|Power metal sinfônico heroico para guerras de guildas e batalhas campais.',
  'claim-the-crown|Claim the Crown|hinos-metal-guerra|intense|mus_war_claim-the-crown.mp3|advance|0.96|260|500|1|Rock/nu-metal de guerra para disputa pela coroa entre guildas.',
  'claim-the-throne|Claim the Throne|hinos-metal-guerra|intense|mus_war_claim-the-throne.mp3|advance|0.96|260|500|1|Metalcore sinfônico dramático com coral sombrio para guerras e raides.',
  'iron-siege-decree|Iron Siege Decree|hinos-metal-guerra|intense|mus_war_iron-siege-decree.mp3|advance|0.96|260|500|1|Deathcore extremo para cercos massivos e ataques totais.',
];

type TrackRow = [
  MusicTrackId,
  string,
  MusicSubcategory,
  MusicEnergyTier,
  string,
  MusicEndBehavior,
  string,
  string,
  string,
  string,
  string,
];

export const MUSIC_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACK_RAW.map((raw) => {
  const [
    id,
    title,
    subcategory,
    energyTier,
    fileName,
    endBehavior,
    gain,
    fadeInMs,
    fadeOutMs,
    urgentFlag,
    mood,
  ] = raw.split('|') as TrackRow;
  const category = MUSIC_SUBCATEGORY_CATEGORY[subcategory];
  const pool = MUSIC_CATEGORY_POOL[category];
  return {
    id,
    title,
    category,
    subcategory,
    pool,
    energyTier,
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

export const CHILLING_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACKS.filter(
  (track) => track.pool === 'chilling',
);

export const BATTLE_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACKS.filter(
  (track) => track.pool === 'battle',
);

export const CHILLING_TRACK_IDS: readonly MusicTrackId[] = CHILLING_TRACKS.map((t) => t.id);
export const BATTLE_TRACK_IDS: readonly MusicTrackId[] = BATTLE_TRACKS.map((t) => t.id);

export const AMBIENT_ACTIVITY_TRACKS: Readonly<
  Record<Exclude<AmbientMusicActivity, 'none'>, MusicTrackId>
> = {
  craft: 'sunlight-loom',
  tavern: 'copper-and-clove',
};

/** Playlists ordenadas de Batalha & Fúria para troca contínua em combate, PvP e guerra. */
export const PVP_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'gods-complain',
  'covenant-reigns',
  'blade-threshold',
  'iron-crown-vow',
  'claim-the-crown',
  'iron-bites-dark',
];

export const PVE_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'covenant-reigns',
  'blade-threshold',
  'rising-sun-oaths',
  'ultimate-call',
  'iron-bites-dark',
  'gods-complain',
];

export const WAR_COMBAT_PLAYLIST: readonly MusicTrackId[] = [
  'iron-crown-vow',
  'claim-the-crown',
  'march-unyielding',
  'decree-of-stone',
  'claim-the-throne',
  'iron-siege-decree',
];

export const MUSIC_TRACK_MAP: Readonly<Record<MusicTrackId, MusicTrackSpec>> = Object.fromEntries(
  MUSIC_TRACKS.map((track) => [track.id, track]),
) as Readonly<Record<MusicTrackId, MusicTrackSpec>>;

export const DEFAULT_PLAYER_MUSIC_PREFERENCES: PlayerMusicPreferences = {
  source: 'dynamic',
  chillingFocus: 'all',
  chilling: {
    playMode: DEFAULT_MUSIC_END_BEHAVIOR === 'repeat' ? 'repeat' : 'sequential',
    excludedTrackIds: [],
    pinnedTrackId: null,
  },
  battle: {
    playMode: 'sequential',
    excludedTrackIds: [],
    pinnedTrackId: null,
  },
};

export const INITIAL_GAME_MUSIC_STATE: GameMusicState = {
  screen: 'title',
  timeOfDay: 'day',
  regionId: 'planicie-dos-marcos',
  cityId: null,
  originPreviewKey: null,
  ambientActivity: 'none',
  combatState: 'none',
  warActive: false,
  underAttackByPlayer: false,
  inSubterraneanLayer: false,
  activeWarZone: null,
  lastAttackerName: null,
  combatTrackIndex: 0,
  ambientTrackIndex: 0,
};

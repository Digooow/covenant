import type { SkyEquatorial } from './sky-ephemeris';
import type { SkyStar } from './sky-star-catalog';

/**
 * Via Láctea (céu cheio de estrelas, pedido do responsável em 26/12): além das ~5.000 estrelas
 * do catálogo, milhares de estrelas fracas (magnitude 6,5 a 9) geradas sempre iguais, com a
 * maior parte concentrada no plano da galáxia e mais ainda perto do centro (Sagitário). A
 * posição do plano é a real (polo norte galáctico J2000), então a faixa nasce e se põe no
 * lugar certo do céu de cada cidade.
 */
export const MILKY_WAY = {
  /** Polo norte galáctico e o ângulo do centro da galáxia (J2000, graus). */
  POLE_RA_DEG: 192.85948,
  POLE_DEC_DEG: 27.12825,
  CENTER_LON_DEG: 122.93192,
  FAINTEST_MAG: 9,
  BRIGHTEST_MAG: 6.5,
  /** Parte das estrelas geradas que fica no plano da galáxia (o resto se espalha no céu). */
  BAND_SHARE: 0.62,
  /** Espessura da faixa (desvio da latitude galáctica, graus) longe e perto do centro. */
  BAND_SIGMA_DEG: 7,
  BULGE_SIGMA_DEG: 13,
  /** Quanto as estrelas da faixa preferem o lado do centro da galáxia. */
  CENTER_PULL: 0.45,
  SEED: 20_261_226,
} as const;

const DEG = Math.PI / 180;
const UINT32 = 4_294_967_296;

/** Gerador pequeno e determinístico (mulberry32): o mesmo céu em todo computador. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  };
}

/** Converte latitude e longitude galácticas (graus) em ascensão reta e declinação. */
export function galacticToEquatorial(lonDeg: number, latDeg: number): SkyEquatorial {
  const b = latDeg * DEG;
  const l = lonDeg * DEG;
  const poleDec = MILKY_WAY.POLE_DEC_DEG * DEG;
  const ascending = MILKY_WAY.CENTER_LON_DEG * DEG - l;
  const sinDec =
    Math.sin(b) * Math.sin(poleDec) + Math.cos(b) * Math.cos(poleDec) * Math.cos(ascending);
  const dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));
  const y = Math.cos(b) * Math.sin(ascending);
  const x = Math.sin(b) * Math.cos(poleDec) - Math.cos(b) * Math.sin(poleDec) * Math.cos(ascending);
  const ra = MILKY_WAY.POLE_RA_DEG * DEG + Math.atan2(y, x);
  return { raDeg: (((ra / DEG) % 360) + 360) % 360, decDeg: dec / DEG };
}

/** Número com distribuição normal (Box-Muller) a partir do gerador. */
function gaussian(random: () => number): number {
  const u = Math.max(random(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

function bandLongitude(random: () => number): number {
  const toCenter = random() < MILKY_WAY.CENTER_PULL;
  return toCenter ? gaussian(random) * 40 : random() * 360 - 180;
}

function starPosition(random: () => number): SkyEquatorial {
  if (random() >= MILKY_WAY.BAND_SHARE) {
    const z = random() * 2 - 1;
    return { raDeg: random() * 360, decDeg: Math.asin(z) / DEG };
  }
  const lon = bandLongitude(random);
  const nearCenter = Math.exp(-(lon * lon) / (2 * 30 * 30));
  const sigma =
    MILKY_WAY.BAND_SIGMA_DEG + (MILKY_WAY.BULGE_SIGMA_DEG - MILKY_WAY.BAND_SIGMA_DEG) * nearCenter;
  const lat = Math.max(-89, Math.min(89, gaussian(random) * sigma));
  return galacticToEquatorial(lon, lat);
}

/**
 * Magnitude com mais estrelas fracas que brilhantes (a contagem cresce ~3× por magnitude) e cor
 * B−V entre azul e laranja, com mais estrelas amareladas.
 */
function starLook(random: () => number): Pick<SkyStar, 'magnitude' | 'colorIndex'> {
  const span = MILKY_WAY.FAINTEST_MAG - MILKY_WAY.BRIGHTEST_MAG;
  const magnitude = MILKY_WAY.BRIGHTEST_MAG + span * Math.pow(random(), 0.45);
  const colorIndex = 0.65 + gaussian(random) * 0.45;
  return { magnitude, colorIndex: Math.max(-0.3, Math.min(1.8, colorIndex)) };
}

/** Estrelas fracas da Via Láctea, sempre as mesmas para o mesmo `count`. */
export function milkyWayStars(count: number): readonly SkyStar[] {
  const random = seededRandom(MILKY_WAY.SEED);
  const stars: SkyStar[] = [];
  for (let index = 0; index < Math.max(0, Math.floor(count)); index += 1) {
    stars.push({ ...starPosition(random), ...starLook(random) });
  }
  return stars;
}

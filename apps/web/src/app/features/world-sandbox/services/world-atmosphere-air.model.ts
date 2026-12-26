import { PLANET_CURVATURE } from './world-curvature.model';

/**
 * Ar da atmosfera redonda (MEL-68, docs/38-ceu-atmosfera-nuvens-e-agua.md §5): uma casca em
 * volta do mesmo planeta que o chão usa (raio da curvatura). O ar é "concentrado" (decisão D3):
 * as escalas de altura reais (8 km e 1,2 km) viram 2,5 km e 0,6 km, e os coeficientes sobem na
 * mesma proporção, então o céu visto do chão fica igual ao da Terra e escurece de verdade
 * dentro da altura do voo (teto de 12 km, topo do ar a 15 km).
 */
const RAYLEIGH_SQUEEZE = 8_000 / 2_500;
const MIE_SQUEEZE = 1_200 / 600;

export const ATMOSPHERE_AIR = {
  PLANET_RADIUS_M: PLANET_CURVATURE.RADIUS_M,
  /**
   * Raio usado só para a sombra do planeta na luz do sol. Com o raio pequeno do desenho
   * (60 km), o alto do ar ficaria iluminado até o sol estar ~37° abaixo do horizonte e a
   * noite quase não chegaria; com o raio da Terra e o ar concentrado o crepúsculo sumiria
   * logo que o sol se põe. Com 250 km o brilho do lado do sol vai de ~8° a ~19° abaixo do
   * horizonte, como o crepúsculo de verdade. A luz é medida pelo "para cima" da câmera,
   * que é onde o sol e a lua são calculados.
   */
  LIGHT_RADIUS_M: 250_000,
  TOP_M: 15_000,
  RAYLEIGH_SCALE_M: 2_500,
  MIE_SCALE_M: 600,
  /** Espalhamento de Rayleigh ao nível do mar (1/m) por canal RGB. */
  RAYLEIGH_BETA: [
    5.802e-6 * RAYLEIGH_SQUEEZE,
    13.558e-6 * RAYLEIGH_SQUEEZE,
    33.1e-6 * RAYLEIGH_SQUEEZE,
  ],
  MIE_SCATTER: 3.996e-6 * MIE_SQUEEZE,
  MIE_EXTINCTION: 4.4e-6 * MIE_SQUEEZE,
  MIE_G: 0.8,
  /** Ozônio: só absorve (deixa o crepúsculo mais azul), numa faixa em volta de ~7,8 km. */
  OZONE_ABSORPTION: [
    0.65e-6 * RAYLEIGH_SQUEEZE,
    1.881e-6 * RAYLEIGH_SQUEEZE,
    0.085e-6 * RAYLEIGH_SQUEEZE,
  ],
  OZONE_CENTER_M: 25_000 / RAYLEIGH_SQUEEZE,
  OZONE_HALF_WIDTH_M: 15_000 / RAYLEIGH_SQUEEZE,
  /** Força da luz do sol e exposição da imagem final (as mesmas do céu anterior). */
  SUN_POWER: 22,
  EXPOSURE: 1.6,
  /** Luz que quica várias vezes no ar, aproximada por um termo isotrópico. */
  MULTI_SCATTER: 0.35,
  /** Chão do planeta além do terreno desenhado (verde-terra escuro). */
  GROUND_ALBEDO: [0.07, 0.09, 0.06],
  /** Brilho fraco do céu noturno (luminescência do ar). */
  AIRGLOW: [0.006, 0.009, 0.022],
  /** Passos da conta na CPU (só para cores de névoa e testes, poucas vezes por segundo). */
  CPU_VIEW_STEPS: 32,
  CPU_LIGHT_STEPS: 40,
} as const;

export type AirVec3 = readonly [number, number, number];

const PI = Math.PI;

function dot(a: AirVec3, b: AirVec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function length3(a: AirVec3): number {
  return Math.sqrt(dot(a, a));
}

function along(origin: AirVec3, dir: AirVec3, t: number): AirVec3 {
  return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
}

/** Distâncias de entrada e saída de um raio numa esfera centrada na origem (null se erra). */
export function raySphere(origin: AirVec3, dir: AirVec3, radius: number): [number, number] | null {
  const b = dot(origin, dir);
  const c = dot(origin, origin) - radius * radius;
  const d = b * b - c;
  if (d < 0) return null;
  const s = Math.sqrt(d);
  return [-b - s, -b + s];
}

/** Densidade relativa (1 no nível do mar) de Rayleigh, Mie e ozônio na altura. */
export function airDensity(heightM: number): AirVec3 {
  const h = Math.max(0, heightM);
  const ozone = Math.max(
    0,
    1 - Math.abs(h - ATMOSPHERE_AIR.OZONE_CENTER_M) / ATMOSPHERE_AIR.OZONE_HALF_WIDTH_M,
  );
  return [
    Math.exp(-h / ATMOSPHERE_AIR.RAYLEIGH_SCALE_M),
    Math.exp(-h / ATMOSPHERE_AIR.MIE_SCALE_M),
    ozone,
  ];
}

/** Extinção (1/m) por canal num ponto com essas densidades. */
export function airExtinction(density: AirVec3): AirVec3 {
  const { RAYLEIGH_BETA: r, OZONE_ABSORPTION: o, MIE_EXTINCTION: m } = ATMOSPHERE_AIR;
  return [
    r[0] * density[0] + m * density[1] + o[0] * density[2],
    r[1] * density[0] + m * density[1] + o[1] * density[2],
    r[2] * density[0] + m * density[1] + o[2] * density[2],
  ];
}

function surfacePoint(heightM: number): AirVec3 {
  return [0, ATMOSPHERE_AIR.PLANET_RADIUS_M + Math.max(1, heightM), 0];
}

/**
 * Quanto da luz do sol atravessa o ar de uma altura até o topo, com o sol a `mu` (seno da
 * altura) acima do horizonte local; 0 quando o planeta tapa o sol. Mesma conta da tabela.
 */
export function sunTransmittance(heightM: number, mu: number): AirVec3 {
  const radius = ATMOSPHERE_AIR.LIGHT_RADIUS_M;
  const point: AirVec3 = [0, radius + Math.max(1, heightM), 0];
  const dir: AirVec3 = [Math.sqrt(Math.max(0, 1 - mu * mu)), mu, 0];
  return transmittanceFrom(point, dir, radius);
}

/** Quanto da luz atravessa o ar de um ponto até o topo, na direção dada (0 se bate no chão). */
export function transmittanceFrom(
  point: AirVec3,
  dir: AirVec3,
  radius: number = ATMOSPHERE_AIR.PLANET_RADIUS_M,
): AirVec3 {
  const { TOP_M: top, CPU_LIGHT_STEPS: steps } = ATMOSPHERE_AIR;
  const ground = raySphere(point, dir, radius);
  if (ground && ground[0] > 0) return [0, 0, 0];
  const exit = raySphere(point, dir, radius + top);
  if (!exit) return [1, 1, 1];
  const seg = Math.max(0, exit[1]) / steps;
  const depth = [0, 0, 0];
  for (let i = 0; i < steps; i += 1) {
    const ext = airExtinction(airDensity(length3(along(point, dir, seg * (i + 0.5))) - radius));
    depth[0] = (depth[0] ?? 0) + (ext[0] ?? 0) * seg;
    depth[1] = (depth[1] ?? 0) + (ext[1] ?? 0) * seg;
    depth[2] = (depth[2] ?? 0) + (ext[2] ?? 0) * seg;
  }
  return [Math.exp(-(depth[0] ?? 0)), Math.exp(-(depth[1] ?? 0)), Math.exp(-(depth[2] ?? 0))];
}

export function rayleighPhase(mu: number): number {
  return (3 / (16 * PI)) * (1 + mu * mu);
}

export function miePhase(mu: number): number {
  const g = ATMOSPHERE_AIR.MIE_G;
  const gg = g * g;
  return (
    ((3 / (8 * PI)) * ((1 - gg) * (1 + mu * mu))) / ((2 + gg) * Math.pow(1 + gg - 2 * g * mu, 1.5))
  );
}

/** Ângulo (rad, negativo) em que o chão do planeta some abaixo da linha dos olhos. */
export function horizonDipRad(heightM: number): number {
  const radius = ATMOSPHERE_AIR.PLANET_RADIUS_M;
  return -Math.acos(radius / (radius + Math.max(1, heightM)));
}

function scatterStep(point: AirVec3, light: AirVec3, mu: number): AirVec3 {
  const { RAYLEIGH_BETA: r, MIE_SCATTER: m, MULTI_SCATTER: ms, PLANET_RADIUS_M } = ATMOSPHERE_AIR;
  const height = length3(point) - PLANET_RADIUS_M;
  const density = airDensity(height);
  const sun = sunTransmittance(height, light[1]);
  const pr = rayleighPhase(mu);
  const pm = miePhase(mu);
  const iso = ms / (4 * PI);
  const scatterChannel = (c: 0 | 1 | 2): number => {
    const scat = (r[c] ?? 0) * density[0] * (pr + iso) + m * density[1] * (pm + iso);
    return scat * (sun[c] ?? 0);
  };
  return [scatterChannel(0), scatterChannel(1), scatterChannel(2)];
}

/**
 * Luz do céu (radiância relativa, antes da exposição) vista de uma altura numa direção, com
 * o sol na direção `light`: espalhamento simples + termo de múltiplo espalhamento, e o chão
 * iluminado quando o raio bate no planeta. Mesma conta do shader da tabela do céu.
 */
export function skyRadiance(heightM: number, dir: AirVec3, light: AirVec3): AirVec3 {
  const { PLANET_RADIUS_M: radius, TOP_M: top, CPU_VIEW_STEPS: steps } = ATMOSPHERE_AIR;
  const origin = surfacePoint(heightM);
  const ground = raySphere(origin, dir, radius);
  const hitsGround = ground !== null && ground[0] > 0;
  const exit = raySphere(origin, dir, radius + top);
  const exitT = exit ? exit[1] : 0;
  const tMax = hitsGround && ground ? ground[0] : Math.max(0, exitT);
  const seg = tMax / steps;
  const mu = dot(dir, light);
  const sum = [0, 0, 0];
  const view = [1, 1, 1];
  for (let i = 0; i < steps; i += 1) {
    const point = along(origin, dir, seg * (i + 0.5));
    const ext = airExtinction(airDensity(length3(point) - radius));
    const scat = scatterStep(point, light, mu);
    for (let c = 0; c < 3; c += 1) {
      const e = Math.max(ext[c] ?? 0, 1e-12);
      const stepT = Math.exp(-e * seg);
      sum[c] = (sum[c] ?? 0) + ((view[c] ?? 0) * (scat[c] ?? 0) * (1 - stepT)) / e;
      view[c] = (view[c] ?? 0) * stepT;
    }
  }
  const lit = hitsGround ? groundLight(light) : [0, 0, 0];
  const channel = (c: 0 | 1 | 2): number =>
    ATMOSPHERE_AIR.SUN_POWER * ((sum[c] ?? 0) + (view[c] ?? 0) * (lit[c] ?? 0));
  return [channel(0), channel(1), channel(2)];
}

function groundLight(light: AirVec3): AirVec3 {
  const cos = Math.max(0, light[1]);
  const sun = sunTransmittance(2, light[1]);
  const albedo = ATMOSPHERE_AIR.GROUND_ALBEDO;
  return [
    (sun[0] * albedo[0] * cos) / PI,
    (sun[1] * albedo[1] * cos) / PI,
    (sun[2] * albedo[2] * cos) / PI,
  ];
}

/** Radiância para a cor de tela, a mesma curva do shader do céu. */
export function exposeSky(radiance: AirVec3): AirVec3 {
  const { EXPOSURE: e, AIRGLOW: glow } = ATMOSPHERE_AIR;
  return [
    1 - Math.exp(-radiance[0] * e) + glow[0],
    1 - Math.exp(-radiance[1] * e) + glow[1],
    1 - Math.exp(-radiance[2] * e) + glow[2],
  ];
}

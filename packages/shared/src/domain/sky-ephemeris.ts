import { type EarthCoordinates } from './world-earth-map';

/**
 * Efemérides de baixa precisão (MEL-62, docs/design-de-jogo/ceu-e-clima-real.md §3): sol pelo
 * Almanaque Astronômico, lua com os termos principais de perturbação (Schlyter/Meeus), tempo
 * sideral e conversão para o céu local. Precisão alvo: menos de 0,5° no sol e na lua.
 * Direções no céu local seguem o mundo: `+x` leste, `+y` para cima, `+z` norte.
 */
export interface SkyEquatorial {
  readonly raDeg: number;
  readonly decDeg: number;
}

export interface SkyHorizontal {
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
  /** Vetor unitário no céu local: leste, cima, norte. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MoonState {
  readonly equatorial: SkyEquatorial;
  readonly eclipticLonDeg: number;
  readonly eclipticLatDeg: number;
  readonly distanceEarthRadii: number;
  /** Fração iluminada do disco: 0 lua nova, 1 lua cheia. */
  readonly illumination: number;
  /** Idade em dias desde a lua nova (0 a ~29,53). */
  readonly ageDays: number;
  readonly waxing: boolean;
}

export type MoonPhaseName =
  | 'new'
  | 'waxing-crescent'
  | 'first-quarter'
  | 'waxing-gibbous'
  | 'full'
  | 'waning-gibbous'
  | 'last-quarter'
  | 'waning-crescent';

const DEG = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_JD = 2_440_587.5;
const J2000_JD = 2_451_545;
const SCHLYTER_EPOCH_JD = 2_451_543.5;
const SYNODIC_MONTH_DAYS = 29.530588853;
const KEPLER_ITERATIONS = 5;

const SUN_ALMANAC = {
  MEAN_ANOMALY: [357.529, 0.98560028],
  MEAN_LONGITUDE: [280.459, 0.98564736],
  CENTER_1: 1.915,
  CENTER_2: 0.02,
  OBLIQUITY: [23.439, -0.00000036],
} as const;

const MOON_ELEMENTS = {
  NODE: [125.1228, -0.0529538083],
  INCLINATION: 5.1454,
  PERIGEE: [318.0634, 0.1643573223],
  SEMI_MAJOR_EARTH_RADII: 60.2666,
  ECCENTRICITY: 0.0549,
  MEAN_ANOMALY: [115.3654, 13.0649929509],
  SUN_MEAN_ANOMALY: [356.047, 0.9856002585],
  SUN_PERIHELION: [282.9404, 4.70935e-5],
} as const;

/** Termos de longitude da lua: [coeficiente°, Mm, Ms, D, F]. */
const MOON_LON_TERMS: readonly (readonly [number, number, number, number, number])[] = [
  [-1.274, 1, 0, -2, 0],
  [0.658, 0, 0, 2, 0],
  [-0.186, 0, 1, 0, 0],
  [-0.059, 2, 0, -2, 0],
  [-0.057, 1, 1, -2, 0],
  [0.053, 1, 0, 2, 0],
  [0.046, 0, -1, 2, 0],
  [0.041, 1, -1, 0, 0],
  [-0.035, 0, 0, 1, 0],
  [-0.031, 1, 1, 0, 0],
  [-0.015, 0, 0, -2, 2],
  [0.011, 1, 0, -4, 0],
];

const MOON_LAT_TERMS: readonly (readonly [number, number, number, number, number])[] = [
  [-0.173, 0, 0, -2, 1],
  [-0.055, 1, 0, -2, -1],
  [-0.046, 1, 0, -2, 1],
  [0.033, 0, 0, 2, 1],
  [0.017, 2, 0, 0, 1],
];

const MOON_DIST_TERMS: readonly (readonly [number, number, number, number, number])[] = [
  [-0.58, 1, 0, -2, 0],
  [-0.46, 0, 0, 2, 0],
];

const GMST = { AT_J2000: 280.46061837, PER_DAY: 360.98564736629 } as const;

const PHASE_BOUNDS: readonly (readonly [number, MoonPhaseName])[] = [
  [0.0339, 'new'],
  [0.2161, 'waxing-crescent'],
  [0.2839, 'first-quarter'],
  [0.4661, 'waxing-gibbous'],
  [0.5339, 'full'],
  [0.7161, 'waning-gibbous'],
  [0.7839, 'last-quarter'],
  [0.9661, 'waning-crescent'],
];

function normalizeDeg(value: number): number {
  return ((value % 360) + 360) % 360;
}

function linear(terms: readonly [number, number], days: number): number {
  return terms[0] + terms[1] * days;
}

export function julianDay(utcMs: number): number {
  return utcMs / MS_PER_DAY + UNIX_EPOCH_JD;
}

function obliquityDeg(utcMs: number): number {
  return linear(SUN_ALMANAC.OBLIQUITY, julianDay(utcMs) - J2000_JD);
}

export function eclipticToEquatorial(
  lonDeg: number,
  latDeg: number,
  obliquity: number,
): SkyEquatorial {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const ecl = obliquity * DEG;
  const x = Math.cos(lat) * Math.cos(lon);
  const y = Math.cos(lat) * Math.sin(lon) * Math.cos(ecl) - Math.sin(lat) * Math.sin(ecl);
  const z = Math.cos(lat) * Math.sin(lon) * Math.sin(ecl) + Math.sin(lat) * Math.cos(ecl);
  return {
    raDeg: normalizeDeg(Math.atan2(y, x) / DEG),
    decDeg: Math.asin(Math.max(-1, Math.min(1, z))) / DEG,
  };
}

/** Longitude eclíptica aparente do sol (graus). */
export function sunEclipticLongitude(utcMs: number): number {
  const days = julianDay(utcMs) - J2000_JD;
  const g = linear(SUN_ALMANAC.MEAN_ANOMALY, days) * DEG;
  const q = linear(SUN_ALMANAC.MEAN_LONGITUDE, days);
  return normalizeDeg(
    q + SUN_ALMANAC.CENTER_1 * Math.sin(g) + SUN_ALMANAC.CENTER_2 * Math.sin(2 * g),
  );
}

export function sunEquatorial(utcMs: number): SkyEquatorial {
  return eclipticToEquatorial(sunEclipticLongitude(utcMs), 0, obliquityDeg(utcMs));
}

function solveKepler(meanAnomalyDeg: number, eccentricity: number): number {
  const m = meanAnomalyDeg * DEG;
  let e = m + eccentricity * Math.sin(m) * (1 + eccentricity * Math.cos(m));
  for (let step = 0; step < KEPLER_ITERATIONS; step += 1) {
    e -= (e - eccentricity * Math.sin(e) - m) / (1 - eccentricity * Math.cos(e));
  }
  return e;
}

function sumTerms(
  terms: readonly (readonly [number, number, number, number, number])[],
  args: readonly [number, number, number, number],
  wave: (radians: number) => number,
): number {
  return terms.reduce(
    (total, [coef, a, b, c, d]) =>
      total + coef * wave((a * args[0] + b * args[1] + c * args[2] + d * args[3]) * DEG),
    0,
  );
}

interface MoonEcliptic {
  readonly lonDeg: number;
  readonly latDeg: number;
  readonly distance: number;
}

function moonEcliptic(utcMs: number): MoonEcliptic {
  const days = julianDay(utcMs) - SCHLYTER_EPOCH_JD;
  const node = linear(MOON_ELEMENTS.NODE, days);
  const perigee = linear(MOON_ELEMENTS.PERIGEE, days);
  const meanAnomaly = linear(MOON_ELEMENTS.MEAN_ANOMALY, days);
  const ecc = MOON_ELEMENTS.ECCENTRICITY;
  const eccAnomaly = solveKepler(meanAnomaly, ecc);
  const xv = MOON_ELEMENTS.SEMI_MAJOR_EARTH_RADII * (Math.cos(eccAnomaly) - ecc);
  const yv = MOON_ELEMENTS.SEMI_MAJOR_EARTH_RADII * Math.sqrt(1 - ecc * ecc) * Math.sin(eccAnomaly);
  const trueAnomaly = Math.atan2(yv, xv) / DEG;
  const radius = Math.hypot(xv, yv);
  const n = node * DEG;
  const vw = (trueAnomaly + perigee) * DEG;
  const inc = MOON_ELEMENTS.INCLINATION * DEG;
  const xh = radius * (Math.cos(n) * Math.cos(vw) - Math.sin(n) * Math.sin(vw) * Math.cos(inc));
  const yh = radius * (Math.sin(n) * Math.cos(vw) + Math.cos(n) * Math.sin(vw) * Math.cos(inc));
  const zh = radius * Math.sin(vw) * Math.sin(inc);
  const sunMean = linear(MOON_ELEMENTS.SUN_MEAN_ANOMALY, days);
  const sunLon = sunMean + linear(MOON_ELEMENTS.SUN_PERIHELION, days);
  const moonLon = node + perigee + meanAnomaly;
  const args = [meanAnomaly, sunMean, moonLon - sunLon, moonLon - node] as const;
  return {
    lonDeg: normalizeDeg(Math.atan2(yh, xh) / DEG + sumTerms(MOON_LON_TERMS, args, Math.sin)),
    latDeg: Math.atan2(zh, Math.hypot(xh, yh)) / DEG + sumTerms(MOON_LAT_TERMS, args, Math.sin),
    distance: radius + sumTerms(MOON_DIST_TERMS, args, Math.cos),
  };
}

export function moonState(utcMs: number): MoonState {
  const ecliptic = moonEcliptic(utcMs);
  const sunLon = sunEclipticLongitude(utcMs);
  const delta = normalizeDeg(ecliptic.lonDeg - sunLon);
  const cosElongation = Math.cos(ecliptic.latDeg * DEG) * Math.cos(delta * DEG);
  return {
    equatorial: eclipticToEquatorial(ecliptic.lonDeg, ecliptic.latDeg, obliquityDeg(utcMs)),
    eclipticLonDeg: ecliptic.lonDeg,
    eclipticLatDeg: ecliptic.latDeg,
    distanceEarthRadii: ecliptic.distance,
    illumination: (1 - cosElongation) / 2,
    ageDays: (delta / 360) * SYNODIC_MONTH_DAYS,
    waxing: delta < 180,
  };
}

export function moonPhaseName(moon: Pick<MoonState, 'ageDays'>): MoonPhaseName {
  const cycle = moon.ageDays / SYNODIC_MONTH_DAYS;
  return PHASE_BOUNDS.find(([limit]) => cycle < limit)?.[1] ?? 'new';
}

/** Tempo sideral médio de Greenwich (graus). */
export function greenwichSiderealDeg(utcMs: number): number {
  return normalizeDeg(GMST.AT_J2000 + GMST.PER_DAY * (julianDay(utcMs) - J2000_JD));
}

export function localSiderealDeg(utcMs: number, lonDeg: number): number {
  return normalizeDeg(greenwichSiderealDeg(utcMs) + lonDeg);
}

/**
 * Matriz 3×3 (por linhas) que leva um vetor equatorial (x para ascensão reta 0°, y para 90°,
 * z para o polo norte celeste) para o céu local (leste, cima, norte). As estrelas usam a mesma.
 */
export function equatorialToLocalMatrix(latDeg: number, lstDeg: number): readonly number[] {
  const phi = latDeg * DEG;
  const lst = lstDeg * DEG;
  const sinL = Math.sin(lst);
  const cosL = Math.cos(lst);
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  return [-sinL, cosL, 0, cosP * cosL, cosP * sinL, sinP, -sinP * cosL, -sinP * sinL, cosP];
}

export function equatorialUnitVector(equatorial: SkyEquatorial): readonly [number, number, number] {
  const ra = equatorial.raDeg * DEG;
  const dec = equatorial.decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

function toHorizontal(x: number, y: number, z: number): SkyHorizontal {
  const altitude = Math.asin(Math.max(-1, Math.min(1, y)));
  return {
    altitudeDeg: altitude / DEG,
    azimuthDeg: normalizeDeg(Math.atan2(x, z) / DEG),
    x,
    y,
    z,
  };
}

export function equatorialToHorizontal(
  equatorial: SkyEquatorial,
  earth: EarthCoordinates,
  utcMs: number,
): SkyHorizontal {
  const m = equatorialToLocalMatrix(earth.latDeg, localSiderealDeg(utcMs, earth.lonDeg));
  const [ex, ey, ez] = equatorialUnitVector(equatorial);
  const row = (i: number): number => (m[i] ?? 0) * ex + (m[i + 1] ?? 0) * ey + (m[i + 2] ?? 0) * ez;
  return toHorizontal(row(0), row(3), row(6));
}

/** Correção de paralaxe da lua (até ~1°): a lua vista da superfície fica mais baixa. */
export function moonTopocentric(
  geocentric: SkyHorizontal,
  distanceEarthRadii: number,
): SkyHorizontal {
  const parallax = Math.asin(1 / distanceEarthRadii);
  const altitude = geocentric.altitudeDeg * DEG - parallax * Math.cos(geocentric.altitudeDeg * DEG);
  const azimuth = geocentric.azimuthDeg * DEG;
  return toHorizontal(
    Math.cos(altitude) * Math.sin(azimuth),
    Math.sin(altitude),
    Math.cos(altitude) * Math.cos(azimuth),
  );
}

export interface SkySnapshot {
  readonly sun: SkyHorizontal;
  readonly moon: SkyHorizontal;
  readonly moonState: MoonState;
  readonly localSiderealDeg: number;
}

/** Sol, lua e tempo sideral do instante num ponto da Terra. */
export function skySnapshotAt(utcMs: number, earth: EarthCoordinates): SkySnapshot {
  const moon = moonState(utcMs);
  return {
    sun: equatorialToHorizontal(sunEquatorial(utcMs), earth, utcMs),
    moon: moonTopocentric(
      equatorialToHorizontal(moon.equatorial, earth, utcMs),
      moon.distanceEarthRadii,
    ),
    moonState: moon,
    localSiderealDeg: localSiderealDeg(utcMs, earth.lonDeg),
  };
}

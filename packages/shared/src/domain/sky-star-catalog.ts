import starData from './data/sky-stars.data.json';

/** Catálogo de estrelas a olho nu (até magnitude 6), ver data/sky-stars.LICENSE.md. */
export interface SkyStar {
  readonly raDeg: number;
  readonly decDeg: number;
  readonly magnitude: number;
  /** Índice de cor B−V: negativo azul, ~0,6 amarelo (sol), acima de 1,4 vermelho. */
  readonly colorIndex: number;
}

const STAR_FIELDS = 4;
const CENTI = 100;

let cachedStars: readonly SkyStar[] | undefined;

/** Estrelas da mais brilhante para a mais fraca. */
export function skyStarCatalog(): readonly SkyStar[] {
  if (cachedStars) return cachedStars;
  const flat = starData.stars;
  const stars: SkyStar[] = [];
  for (let i = 0; i + STAR_FIELDS <= flat.length; i += STAR_FIELDS) {
    stars.push({
      raDeg: (flat[i] ?? 0) / CENTI,
      decDeg: (flat[i + 1] ?? 0) / CENTI,
      magnitude: (flat[i + 2] ?? 0) / CENTI,
      colorIndex: (flat[i + 3] ?? 0) / CENTI,
    });
  }
  cachedStars = stars;
  return stars;
}

/** Estrelas até a magnitude limite (mais brilhantes que `limit`). */
export function skyStarsBrighterThan(limit: number): readonly SkyStar[] {
  return skyStarCatalog().filter((star) => star.magnitude <= limit);
}

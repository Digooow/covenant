import type { CloudCover, CloudLayer } from './world-cloud-field';

/**
 * Camadas grossas de nuvem (pedido do responsável em 26/12): além das nuvens soltas
 * (`world-cloud-field.ts`), o céu encoberto vira um teto contínuo, com buracos onde a cobertura
 * real não fecha. Quem voa por dentro não enxerga nada; quem voa por cima vê o topo branco no
 * lugar do chão. A forma vem de um ruído 2D determinístico no referencial que anda com o vento
 * de altitude: o mesmo cálculo roda aqui (para saber se a câmera está dentro) e no shader.
 */
export interface CloudDeck {
  readonly layer: CloudLayer;
  readonly baseM: number;
  readonly topM: number;
  /** Fração do céu que a camada cobre (0 a 1), da cobertura real. */
  readonly coverage: number;
  /** Opacidade máxima: 1 nas camadas baixa e média, fina no cirro. */
  readonly opacity: number;
  /** Escurece a base da camada com chuva e tempestade (0 a 1). */
  readonly darkness: number;
}

interface DeckRule {
  readonly layer: CloudLayer;
  readonly baseM: number;
  readonly thicknessM: readonly [number, number];
  /** Cobertura a partir da qual a camada aparece. */
  readonly fromCover: number;
  readonly opacity: number;
  /** Tamanho das manchas (m) e quanto elas se esticam no sentido do vento. */
  readonly featureM: number;
  readonly stretch: number;
}

const DECK_RULES: readonly DeckRule[] = [
  {
    layer: 'low',
    baseM: 1_500,
    thicknessM: [700, 2_200],
    fromCover: 0.6,
    opacity: 1,
    featureM: 2_600,
    stretch: 1.3,
  },
  {
    layer: 'mid',
    baseM: 3_700,
    thicknessM: [400, 1_100],
    fromCover: 0.55,
    opacity: 1,
    featureM: 4_200,
    stretch: 1.8,
  },
  {
    layer: 'high',
    baseM: 7_800,
    thicknessM: [200, 450],
    fromCover: 0.3,
    opacity: 0.5,
    featureM: 5_000,
    stretch: 5,
  },
];

export const CLOUD_DECK = {
  RULES: DECK_RULES,
  /** Oitavas do ruído (o shader usa as mesmas). */
  OCTAVES: 4,
  /** Largura da borda macia da mancha (em unidades do ruído). */
  EDGE: 0.06,
  /** Quanto da espessura, em cada ponta, a névoa leva para fechar ao entrar na camada (m). */
  FADE_M: 180,
} as const;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Camadas que existem com a cobertura real de cada altura; a chuva escurece a base. */
export function cloudDecksFor(cover: CloudCover, stormShare = 0): CloudDeck[] {
  return DECK_RULES.flatMap((rule) => {
    const value = Math.min(1, Math.max(0, cover[rule.layer]));
    if (value <= rule.fromCover) return [];
    const coverage = smoothstep(rule.fromCover, 1, value);
    const [thin, thick] = rule.thicknessM;
    return [
      {
        layer: rule.layer,
        baseM: rule.baseM,
        topM: rule.baseM + thin + (thick - thin) * coverage,
        coverage,
        opacity: rule.opacity,
        darkness: rule.layer === 'high' ? 0 : Math.min(1, Math.max(0, stormShare)) * coverage,
      },
    ];
  });
}

const f32 = Math.fround;

function fract(x: number): number {
  return f32(x - Math.floor(x));
}

/** Mesmo `hash12` do shader (sem seno, estável em float de 32 bits). */
export function deckHash(x: number, y: number): number {
  let a = fract(f32(x * 0.1031));
  let b = fract(f32(y * 0.1031));
  let c = fract(f32(x * 0.1031));
  const d = f32(a * f32(b + 33.33) + f32(b * f32(c + 33.33)) + f32(c * f32(a + 33.33)));
  a = f32(a + d);
  b = f32(b + d);
  c = f32(c + d);
  return fract(f32(f32(a + b) * c));
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = deckHash(ix, iy);
  const b = deckHash(ix + 1, iy);
  const c = deckHash(ix, iy + 1);
  const d = deckHash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Ruído fractal das manchas (0 a ~1), nas mesmas oitavas e passos do shader. */
export function deckNoise(x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  let px = x;
  let py = y;
  for (let octave = 0; octave < CLOUD_DECK.OCTAVES; octave += 1) {
    sum += amp * valueNoise(px, py);
    px = px * 2.03 + 17.1;
    py = py * 2.03 + 5.7;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

/** Limiar do ruído para a cobertura: com 1 fecha o céu, com 0,5 cobre cerca de metade. */
export function deckThreshold(coverage: number): number {
  return 0.5 + (0.5 - coverage) * 0.62;
}

function deckRule(layer: CloudLayer): DeckRule {
  return DECK_RULES.find((rule) => rule.layer === layer) ?? (DECK_RULES[0] as DeckRule);
}

/**
 * Quanto a coluna da camada é nuvem num ponto (0 buraco, 1 nuvem cheia), no referencial das
 * nuvens (posição no mundo menos `cloudDriftAt`).
 */
export function deckDensityAt(deck: CloudDeck, frameX: number, frameZ: number): number {
  const rule = deckRule(deck.layer);
  const x = frameX / (rule.featureM * rule.stretch);
  const y = frameZ / rule.featureM;
  const t = deckThreshold(deck.coverage);
  return smoothstep(t - CLOUD_DECK.EDGE, t + CLOUD_DECK.EDGE, deckNoise(x, y)) * deck.opacity;
}

export interface DeckView {
  /** Quanto a câmera está mergulhada numa camada (0 fora, 1 sem enxergar nada). */
  readonly inside: number;
  readonly insideLayer: CloudLayer | null;
}

/** Diz se a câmera está dentro de alguma camada (e de qual), para a névoa e o corte de desenho. */
export function deckViewAt(
  decks: readonly CloudDeck[],
  frameX: number,
  frameZ: number,
  altitudeM: number,
): DeckView {
  let best: DeckView = { inside: 0, insideLayer: null };
  for (const deck of decks) {
    if (altitudeM <= deck.baseM || altitudeM >= deck.topM) continue;
    const depth = Math.min(altitudeM - deck.baseM, deck.topM - altitudeM);
    const inside = smoothstep(0, CLOUD_DECK.FADE_M, depth) * deckDensityAt(deck, frameX, frameZ);
    if (inside > best.inside) best = { inside, insideLayer: deck.layer };
  }
  return best;
}

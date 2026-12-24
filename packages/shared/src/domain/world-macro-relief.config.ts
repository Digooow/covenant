/** Números do relevo grande (doc 37 §5, coerência §12). Horizontais em fração do planeta. */
export type NoiseOctave = readonly [cellShare: number, share: number, salt: number];

export const MACRO_RELIEF = {
  WARP: { CELL_SHARE: 0.0085, AMPLITUDE_SHARE: 0.003, SALT_X: 3_001, SALT_Z: 3_011 },
  FIELDS: { ARIDITY: [0.07, 0.022, 3_801, 3_809], DETAIL_SHARE: 0.25, CONTRAST: 2.2 },
  /** Dobra extra só no traçado de vales e cânions: o curso serpenteia em vez de seguir reto. */
  MEANDER: { CELL_SHARE: 0.0032, AMPLITUDE_SHARE: 0.0011, SALT_X: 3_021, SALT_Z: 3_031 },
  RANGE: {
    BELT_SHARE: 0.045,
    CONVERGE_START: 0.05,
    CONVERGE_FULL: 0.5,
    MASK_POWER: 1.3,
    BASE_SHARE: 0.25,
    PEAK_M: 4_200,
    /** Multifractal de cristas: cada oitava só pesa onde a anterior já é crista. */
    OCTAVES: [
      [0.03, 0.42, 3_101],
      [0.013, 0.26, 3_111],
      [0.006, 0.16, 3_121],
      [0.0028, 0.1, 3_131],
      [0.0013, 0.06, 3_141],
      [0.0006, 0.035, 3_161],
      [0.00028, 0.02, 3_171],
    ] as readonly NoiseOctave[],
    DETAIL_GAIN: 2,
    /** Oitavas finas (de SMOOTH_FROM) sem crista; quina arredondada; giro da grade por oitava. */
    CRESTS: {
      SMOOTH_FROM: 4,
      ROUND: 0.25,
      TWISTS: [
        [1, 1],
        [2, 1],
        [1, 2],
        [3, 1],
        [1, 3],
        [3, 2],
        [2, 3],
      ] as readonly (readonly [number, number])[],
    },
    /** Cristas paralelas à borda da placa (várias cordilheiras lado a lado). */
    PARALLEL: { SPACING_SHARE: 0.03, PHASE_CELL_SHARE: 0.04, SALT: 3_151, MIX: 0.25 },
  },
  /** Serra antiga: gasta, sem o detalhe fino (só 4 oitavas de crista). */
  OLD_RANGE: { BELT_SHARE: 0.035, PEAK_M: 1_500, CONVERGE_START: 0.1, MASK_POWER: 1.6, OCTAVES: 4 },
  FOOTHILLS: {
    BAND_SHARE: 0.11,
    AMPLITUDE_M: 600,
    LOWLAND_M: 80,
    OCTAVES: [
      [0.012, 0.6, 3_201],
      [0.005, 0.4, 3_211],
    ] as readonly NoiseOctave[],
  },
  RIFT: {
    HALF_WIDTH_SHARE: 0.012,
    WALL_SHARE: 0.006,
    SHOULDER_SHARE: 0.03,
    DEPTH_M: 300,
    SHOULDER_M: 350,
    DIVERGE_START: -0.1,
    DIVERGE_FULL: -0.5,
  },
  PLATEAU: {
    CELL_SHARE: 0.05,
    SALT: 3_301,
    START: 0.55,
    EDGE: 0.04,
    LEVEL_M: 700,
    TOP_CELL_SHARE: 0.0035,
    TOP_SALT: 3_311,
    TOP_M: 60,
    ARIDITY_START: 0.55,
    ARIDITY_FULL: 0.75,
  },
  VALLEY: {
    CELL_SHARE: 0.03,
    SALT: 3_401,
    HALF_WIDTH_M: 120,
    WALL_SHARE: 0.006,
    FLOOR_SHARE: 0.3,
    PROFILE_POWER: 1.6,
  },
  CANYON: {
    CELL_SHARE: 0.007,
    SALT: 3_501,
    HALF_WIDTH_M: 25,
    WALL_M: 60,
    DEPTH_M: 450,
    STEP_M: 45,
    STEP_EDGE: 0.3,
    /** Cânion só corta o planalto de verdade, não a beira dele. */
    MESA_START: 0.5,
    MESA_FULL: 0.85,
  },
  SINKHOLE: {
    CELL_M: 900,
    SALT: 3_601,
    CHANCE: 0.22,
    /** Mais dolinas nos contrafortes rochosos (relevo cárstico). */
    KARST_CHANCE: 0.6,
    MIN_RADIUS_M: 15,
    MAX_RADIUS_M: 70,
    DEPTH_RATIO: 0.55,
    CENTER_MARGIN: 0.2,
  },
  /** Faixa de `sampleLandness` em que o relevo nasce da linha da costa terra adentro. */
  SHORE: { START: 0.02, FULL: 0.5 },
  SPAWN_CALM: { INNER_M: 450, OUTER_M: 1_400 },
  ISOLINE_PROBE_M: 6,
  MEDIAN_LEVEL: 0.5,
} as const;

/**
 * O runner do CI não tem GPU: o mundo 3D roda em WebGL por software (SwiftShader), a poucos quadros
 * por segundo. Estes limites cobrem esse ritmo; com GPU os testes terminam muito antes.
 */
export const WORLD_TEST_TIMEOUT_MS = 240_000;
/** Espera por algo que depende do próximo quadro do mundo (andar, voar, teleportar). */
export const WORLD_FRAME_POLL_TIMEOUT_MS = 40_000;

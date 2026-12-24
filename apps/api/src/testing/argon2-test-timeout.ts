/**
 * Tempo de cada teste que roda Argon2id de verdade (64 MiB, 3 passadas). Numa máquina livre o
 * hash leva ~0,1 s, mas no runner do PC, com os testes do shared varrendo o planeta ao mesmo
 * tempo, um teste com quatro hashes passou dos 5 s padrão do Jest (CI do d75602b).
 */
export const ARGON2_TEST_TIMEOUT_MS = 30_000;

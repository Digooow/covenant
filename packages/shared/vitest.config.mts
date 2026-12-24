import { defineConfig } from 'vitest/config';

// Os testes de domínio varrem o planeta de 200 × 200 km: 5 s (padrão) estouram no runner carregado.
const PLANET_SWEEP_TIMEOUT_MS = 60_000;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    testTimeout: PLANET_SWEEP_TIMEOUT_MS,
  },
});

// @ts-check
import globals from 'globals';
import { createWorkspaceEslintConfig, maxLinesRule } from './eslint.base.mjs';

const baseConfigs = createWorkspaceEslintConfig({
  ignores: [
    'apps/**',
    'packages/**',
    'node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.angular/**',
    'eslint.config.mjs',
    'eslint.base.mjs',
  ],
  languageOptions: {
    globals: { ...globals.node },
    parserOptions: {
      tsconfigRootDir: import.meta.dirname,
    },
  },
  extraRules: {
    'prettier/prettier': [
      'error',
      {
        singleQuote: true,
        trailingComma: 'all',
        printWidth: 100,
        endOfLine: 'auto',
      },
    ],
  },
  specFiles: ['scripts/**/*.spec.mjs'],
  specMaxLines: 1650,
  extraConfigs: [
    {
      files: ['scripts/ci-parity-checks.mjs', 'scripts/docker-parity-checks.mjs', 'scripts/run-verify-suite.mjs'],
      rules: { 'max-lines': maxLinesRule(360) },
    },
    {
      files: ['scripts/game-assets-gate.mjs'],
      rules: { 'max-lines': maxLinesRule(500) },
    },
    {
      files: ['scripts/sonar-quality-gate.mjs', 'scripts/ui-quality-gate.mjs'],
      rules: { 'max-lines': maxLinesRule(950) },
    },
  ],
});

export default baseConfigs.map((cfg) => {
  const keys = Object.keys(cfg);
  if (cfg.files || (keys.length === 1 && keys[0] === 'ignores')) {
    return cfg;
  }
  return { ...cfg, files: ['scripts/**/*.mjs'] };
});

// @ts-check
import globals from 'globals';
import {
  createWorkspaceEslintConfig,
  maxLinesRule,
} from '../../eslint.base.mjs';

export default createWorkspaceEslintConfig({
  ignores: ['eslint.config.mjs'],
  typeChecked: true,
  languageOptions: {
    globals: { ...globals.node, ...globals.jest },
    sourceType: 'commonjs',
    parserOptions: {
      projectService: true,
      tsconfigRootDir: import.meta.dirname,
    },
  },
  extraRules: {
    '@typescript-eslint/no-unsafe-argument': 'warn',
    'no-restricted-syntax': [
      'error',
      {
        selector:
          String.raw`CallExpression[callee.property.name=/^\$(?:queryRawUnsafe|executeRawUnsafe)$/]`,
        message:
          'Use tagged-template $queryRaw/$executeRaw instead of *Unsafe SQL methods.',
      },
    ],
  },
  specFiles: ['src/**/*.spec.ts', 'test/**/*.ts', 'src/testing/**/*.ts'],
  extraConfigs: [
    {
      files: ['src/**/*.spec.ts', 'test/**/*.ts', 'src/testing/**/*.ts'],
      rules: {
        '@typescript-eslint/unbound-method': 'off',
      },
    },
    {
      files: ['test/**/*.ts'],
      rules: {
        'sonarjs/no-hardcoded-ip': 'error',
      },
    },
    {
      files: ['src/modules/auth/auth.service.spec.ts'],
      rules: { 'max-lines': maxLinesRule(800) },
    },
    {
      files: [
        'src/modules/auth/credentials-auth.service.ts',
        'src/modules/auth/token-refresh.service.ts',
      ],
      rules: { 'max-params': ['error', 9] },
    },
  ],
});

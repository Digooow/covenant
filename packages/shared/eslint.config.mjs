// @ts-check
import globals from 'globals';
import { createWorkspaceEslintConfig } from '../../eslint.base.mjs';

export default [
  ...createWorkspaceEslintConfig({
    ignores: ['dist/**', 'eslint.config.mjs'],
    typeAwareSonarRules: true,
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  }),
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportDeclaration[source.value='zod'] > ImportSpecifier[imported.name='z']",
          message:
            "Use `import * as z from 'zod'` em @covenant/shared: o named export `z` no Zod v4 quebra o tree-shaking e arrasta ~330 kB de locales para o bundle web.",
        },
      ],
    },
  },
];

import path from 'node:path';
import { build } from 'esbuild';

/**
 * O gerador do mundo mora no app web (TypeScript). Aqui ele é empacotado como está e roda no Node:
 * a lista fixa sai das mesmas regras que desenham o mundo, sem cópia do código.
 */
const SERVICES = 'apps/web/src/app/features/world-sandbox/services';
const ENTRY = [
  `export { generateChunkScenery } from './world-scenery.model';`,
  `export { NATURE_KIT_CATALOG, natureModelUrl } from './world-nature-kit.catalog';`,
  `export { leafShellSpecFor } from './world-leaf-shell.model';`,
].join('\n');

export async function loadWorldGenerator(repoRoot) {
  const bundle = await build({
    stdin: {
      contents: ENTRY,
      resolveDir: path.join(repoRoot, SERVICES),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    logLevel: 'error',
    alias: {
      '@covenant/shared': path.join(repoRoot, 'packages/shared/dist/index.mjs'),
    },
  });
  const source = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
  return import(`data:text/javascript;base64,${source}`);
}

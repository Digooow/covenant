import path from 'node:path';
import { createRequire } from 'node:module';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const apiRequire = createRequire(path.join(REPO_ROOT, 'apps', 'api', 'package.json'));
const { PostgresSaver } = apiRequire('@langchain/langgraph-checkpoint-postgres');

const connectionString =
  process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim();

if (!connectionString) {
  console.error('[checkpointer-setup] DATABASE_URL_UNPOOLED ou DATABASE_URL é obrigatória.');
  process.exit(1);
}

const saver = PostgresSaver.fromConnString(connectionString, {
  schema: 'public',
});

try {
  await saver.setup();
  console.log('[checkpointer-setup] Tabelas PostgresSaver prontas (schema public).');
} finally {
  await saver.end().catch(() => undefined);
}

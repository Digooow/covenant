#!/usr/bin/env node
/**
 * Sobe o Covenant inteiro no PC com um comando (`npm run local`), sem tocar no Neon:
 * Postgres (pgvector), Redis, Redpanda, MinIO e Mailpit no Docker, migrações no banco local,
 * API NestJS em :3100 e web Angular em :4300. Antes de subir, a cópia anda sozinha para a
 * `origin/main` quando não tem trabalho local (`local-git-sync.mjs`); `npm run local:watch` faz isso
 * a cada 90 s e reinicia API e web. `--no-update` desliga a atualização. `npm run local:down` para os contêineres e
 * `npm run local:reset` apaga os dados do modo local (só do projeto Compose `covenant-local`).
 *
 * O modo local usa projeto Compose, nomes de contêiner, volumes e senha do banco próprios, fixos
 * em qualquer cópia do repo: o volume de um `infra:up` antigo, criado com outra senha do `.env`,
 * dava `P1000` no `prisma migrate deploy`.
 *
 * As portas fogem das que o CI usa no runner do mesmo PC (5432, 6379, 19092, 9000, 3000, 4200),
 * então jogar localmente e rodar o CI ao mesmo tempo não brigam por porta.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startApps } from './local-apps.mjs';
import { fillEnvTemplate, isLocalDatabaseUrl, parseEnvFile } from './local-env.mjs';
import { createGitRunner, hasSafeUpdate, syncWithOrigin } from './local-git-sync.mjs';
import { findExecutable } from './resolve-executable.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const ENV_FILE = path.join(REPO_ROOT, '.env');
const ENV_TEMPLATE = path.join(REPO_ROOT, '.env.example');
const COMPOSE_FILE = path.join(REPO_ROOT, 'infra', 'docker', 'docker-compose.yml');
const COMPOSE_LOCAL_FILE = path.join(REPO_ROOT, 'infra', 'docker', 'docker-compose.local.yml');
const COMPOSE_PROJECT = 'covenant-local';
const IS_WINDOWS = process.platform === 'win32';
const NPM_COMMAND = IS_WINDOWS ? 'npm.cmd' : 'npm';

export { fillEnvTemplate, isLocalDatabaseUrl, parseEnvFile } from './local-env.mjs';

export const LOCAL_PORTS = Object.freeze({
  POSTGRES_PORT: 5434,
  REDIS_PORT: 6380,
  REDPANDA_KAFKA_PORT: 19093,
  REDPANDA_PROXY_PORT: 18083,
  MINIO_API_PORT: 9010,
  MINIO_CONSOLE_PORT: 9011,
  MAILPIT_SMTP_PORT: 1026,
  MAILPIT_UI_PORT: 8026,
  API_PORT: 3100,
  WEB_PORT: 4300,
});

/**
 * Banco só do modo local. O `docker-compose.local.yml` cria o volume com `trust` (porta presa em
 * 127.0.0.1), então a URL vai sem senha e nenhuma cópia do repo ou `.env` dá `P1000`.
 */
const LOCAL_DATABASE_USER = 'covenant';
const LOCAL_DATABASE_NAME = 'covenant';

/** Portas que cada serviço publica; checadas antes de subir para avisar se outro programa já as usa. */
export const SERVICE_PORTS = Object.freeze({
  postgres: [LOCAL_PORTS.POSTGRES_PORT],
  redis: [LOCAL_PORTS.REDIS_PORT],
  redpanda: [LOCAL_PORTS.REDPANDA_KAFKA_PORT, LOCAL_PORTS.REDPANDA_PROXY_PORT],
  minio: [LOCAL_PORTS.MINIO_API_PORT, LOCAL_PORTS.MINIO_CONSOLE_PORT],
  mailpit: [LOCAL_PORTS.MAILPIT_SMTP_PORT, LOCAL_PORTS.MAILPIT_UI_PORT],
});

const CORE_SERVICES = Object.keys(SERVICE_PORTS);

/**
 * Só `.cmd`/`.bat` no Windows precisam de shell (o Node recusa executá-los direto). Um `.exe`
 * como o docker roda sem shell: com `shell: true` o cmd quebra o caminho em `C:\Program Files`.
 */
export function needsShell(command, platform = process.platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(command);
}

/** Variáveis que a API, o Prisma e o Compose recebem: sempre os serviços do Docker, nunca o Neon. */
export function buildLocalEnv(fileValues) {
  const databaseUrl = `postgresql://${LOCAL_DATABASE_USER}@127.0.0.1:${LOCAL_PORTS.POSTGRES_PORT}/${LOCAL_DATABASE_NAME}?schema=public`;
  const webOrigin = `http://127.0.0.1:${LOCAL_PORTS.WEB_PORT}`;
  const ports = Object.fromEntries(
    Object.entries(LOCAL_PORTS).map(([key, port]) => [key, String(port)]),
  );
  return {
    ...ports,
    POSTGRES_USER: LOCAL_DATABASE_USER,
    POSTGRES_PASSWORD: fileValues.get('POSTGRES_PASSWORD') || LOCAL_DATABASE_USER,
    POSTGRES_DB: LOCAL_DATABASE_NAME,
    NODE_ENV: 'development',
    DATABASE_URL: databaseUrl,
    DATABASE_URL_UNPOOLED: databaseUrl,
    REDIS_URL: `redis://127.0.0.1:${LOCAL_PORTS.REDIS_PORT}`,
    KAFKA_BROKERS: `127.0.0.1:${LOCAL_PORTS.REDPANDA_KAFKA_PORT}`,
    KAFKA_SSL: 'false',
    S3_ENDPOINT: `http://127.0.0.1:${LOCAL_PORTS.MINIO_API_PORT}`,
    MAIL_TRANSPORT: 'smtp',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(LOCAL_PORTS.MAILPIT_SMTP_PORT),
    SMTP_SECURE: 'false',
    OTEL_ENABLED: 'false',
    ORIGIN_SHARED_SECRET: '',
    CORS_ORIGINS: `http://localhost:${LOCAL_PORTS.WEB_PORT},${webOrigin}`,
    WEBAUTHN_RP_ID: '127.0.0.1',
    WEBAUTHN_ORIGIN: webOrigin,
    GOOGLE_REDIRECT_URI: `${webOrigin}/api/v1/auth/google/callback`,
  };
}

function log(message) {
  console.log(`[local] ${message}`);
}

function fail(message) {
  console.error(`[local] ${message}`);
  process.exit(1);
}

function ensureEnvFile() {
  if (fs.existsSync(ENV_FILE)) return;
  fs.writeFileSync(ENV_FILE, fillEnvTemplate(fs.readFileSync(ENV_TEMPLATE, 'utf8')));
  log('.env criado a partir do .env.example, com senhas locais aleatórias.');
}

function warnAboutRemoteDatabase(fileValues) {
  const remote = ['DATABASE_URL', 'DATABASE_URL_UNPOOLED'].filter((key) => {
    const value = fileValues.get(key);
    return value && !isLocalDatabaseUrl(value);
  });
  if (remote.length === 0) return;
  log(
    `${remote.join(' e ')} do .env aponta(m) para um banco remoto; o modo local ignora e usa o Postgres do Docker.`,
  );
}

function runOrFail(command, args, env, label, hint = '') {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    env,
    stdio: 'inherit',
    shell: needsShell(command),
  });
  if (result.status === 0) return;
  const code = result.status ?? 'desconhecido';
  fail([`${label} falhou (código ${code}).`, hint].filter(Boolean).join(' '));
}

function resolveDocker() {
  const docker = findExecutable('docker');
  if (!docker) fail('Docker não encontrado. Instale ou abra o Docker Desktop e rode de novo.');
  const probe = spawnSync(docker, ['info'], { stdio: 'ignore' });
  if (probe.status !== 0)
    fail('O Docker não respondeu. Abra o Docker Desktop, espere ficar verde e rode de novo.');
  return docker;
}

function composeArgs(...rest) {
  return [
    'compose',
    '--project-name',
    COMPOSE_PROJECT,
    '--env-file',
    ENV_FILE,
    '-f',
    COMPOSE_FILE,
    '-f',
    COMPOSE_LOCAL_FILE,
    ...rest,
  ];
}

function isPortBusy(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.once('listening', () => server.close(() => resolve(false)));
    server.listen(port, '127.0.0.1');
  });
}

/** Portas dos serviços ainda parados que outro programa já ocupa. */
export async function findBusyPorts(stoppedServices, probe = isPortBusy) {
  const ports = stoppedServices.flatMap((service) => SERVICE_PORTS[service] ?? []);
  const busy = await Promise.all(ports.map(async (port) => ((await probe(port)) ? port : null)));
  return busy.filter((port) => port !== null);
}

function listRunningServices(docker, env) {
  const result = spawnSync(docker, composeArgs('ps', '--services', '--status', 'running'), {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
  });
  return new Set((result.stdout ?? '').split(/\r?\n/).filter(Boolean));
}

async function ensurePortsFree(docker, env) {
  const running = listRunningServices(docker, env);
  const stopped = CORE_SERVICES.filter((service) => !running.has(service));
  const busy = await findBusyPorts(stopped);
  if (busy.length === 0) return;
  const filters = busy.map((port) => `--filter publish=${port}`).join(' ');
  fail(
    `Porta(s) ${busy.join(', ')} já em uso por outro programa. Veja quem é com \`docker ps ${filters}\`, pare (\`docker stop <nome>\`) e rode de novo.`,
  );
}

async function startInfrastructure(docker, env) {
  await ensurePortsFree(docker, env);
  log(`Subindo ${CORE_SERVICES.join(', ')} no Docker...`);
  runOrFail(docker, composeArgs('up', '-d', '--wait', ...CORE_SERVICES), env, 'docker compose up');
  runOrFail(
    docker,
    composeArgs('run', '--rm', '--no-deps', 'minio-init'),
    env,
    'criação dos buckets do MinIO',
  );
}

const DB_HINT = `Se foi P1000 (senha), algo diferente do banco do modo local responde na porta ${LOCAL_PORTS.POSTGRES_PORT} (veja \`docker ps --filter publish=${LOCAL_PORTS.POSTGRES_PORT}\`); se o banco do modo local tiver dados velhos, \`npm run local:reset\` apaga só ele.`;

/**
 * Apaga o cache do dev-server Vite/Angular (`apps/web/.angular/cache`) para evitar que um bundle
 * antigo de `@covenant/shared` em `vite/deps` fique sem exports recém-criados após `build:shared`.
 */
export function clearStaleWebViteCache(repoRoot = REPO_ROOT) {
  const cacheDir = path.join(repoRoot, 'apps', 'web', '.angular', 'cache');
  if (!fs.existsSync(cacheDir)) return false;
  fs.rmSync(cacheDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  return true;
}

function prepareWorkspace(env) {
  const steps = [
    [['run', 'build:shared'], 'build do @covenant/shared'],
    [['run', 'build:mcp'], 'build do @covenant/mcp'],
    [['run', 'prisma:generate', '--workspace=covenant-api'], 'prisma generate'],
    [['run', 'prisma:deploy', '--workspace=covenant-api'], 'migrações no Postgres local', DB_HINT],
  ];
  for (const [args, label, hint] of steps) {
    log(`${label}...`);
    runOrFail(NPM_COMMAND, args, env, label, hint);
  }
  if (clearStaleWebViteCache()) {
    log('cache do Vite/Angular limpo para refletir @covenant/shared.');
  }
}

const WEB_ARGS = [
  '--port',
  String(LOCAL_PORTS.WEB_PORT),
  '--host',
  '127.0.0.1',
  '--proxy-config',
  'proxy.local.json',
];
const WATCH_INTERVAL_MS = 90 * 1000;

function launchApps(env, onUnexpectedExit) {
  const apps = startApps({
    npmCommand: NPM_COMMAND,
    shell: needsShell(NPM_COMMAND),
    cwd: REPO_ROOT,
    env,
    webArgs: WEB_ARGS,
    onUnexpectedExit,
  });
  log(
    `Jogo: http://127.0.0.1:${LOCAL_PORTS.WEB_PORT}  ·  API: http://127.0.0.1:${LOCAL_PORTS.API_PORT}/health/ready  ·  E-mails: http://127.0.0.1:${LOCAL_PORTS.MAILPIT_UI_PORT}`,
  );
  log('Ctrl+C para a API e a web; os contêineres continuam até `npm run local:down`.');
  return apps;
}

/** Puxa a origin/main quando é seguro e roda `npm ci` se o lockfile mudou (ou faltar node_modules). */
function updateCode(env, allowUpdate) {
  const sync = allowUpdate
    ? syncWithOrigin(createGitRunner(REPO_ROOT))
    : {
        updated: false,
        lockfileChanged: false,
        message: 'Atualização automática desligada (--no-update).',
      };
  if (sync.message) log(sync.message);
  const missingDeps = !fs.existsSync(path.join(REPO_ROOT, 'node_modules'));
  if (sync.lockfileChanged || missingDeps) {
    log('Dependências mudaram: npm ci...');
    runOrFail(NPM_COMMAND, ['ci', '--no-audit', '--no-fund'], env, 'npm ci');
  }
}

function watchOrigin(env, firstApps) {
  let apps = firstApps;
  let busy = false;
  const runGit = createGitRunner(REPO_ROOT);
  log(
    `Modo watch: confiro a origin/main a cada ${WATCH_INTERVAL_MS / 1000} s e reinicio sozinho quando ela andar.`,
  );
  setInterval(async () => {
    if (busy || !hasSafeUpdate(runGit)) return;
    busy = true;
    log('Commit novo na origin/main: parando API e web para atualizar...');
    await apps.stop();
    updateCode(env, true);
    prepareWorkspace(env);
    apps = launchApps(env, () => log('A API ou a web parou; tento de novo no próximo commit.'));
    busy = false;
  }, WATCH_INTERVAL_MS);
  return () => apps;
}

const COMPOSE_MODES = Object.freeze({
  down: { args: ['stop', ...CORE_SERVICES], label: 'docker compose stop' },
  reset: { args: ['down', '--volumes'], label: 'docker compose down --volumes (modo local)' },
});

async function main(mode, allowUpdate) {
  ensureEnvFile();
  const fileValues = parseEnvFile(fs.readFileSync(ENV_FILE, 'utf8'));
  const env = { ...process.env, ...buildLocalEnv(fileValues) };
  if (!isLocalDatabaseUrl(env.DATABASE_URL))
    fail('Banco local inválido; abortando para não tocar no Neon.');
  const docker = resolveDocker();
  const composeMode = COMPOSE_MODES[mode];
  if (composeMode) {
    runOrFail(docker, composeArgs(...composeMode.args), env, composeMode.label);
    return;
  }
  warnAboutRemoteDatabase(fileValues);
  updateCode(env, allowUpdate);
  await startInfrastructure(docker, env);
  prepareWorkspace(env);
  const watching = mode === 'watch';
  const firstApps = launchApps(env, () => {
    if (!watching) process.exit(1);
    log('A API ou a web parou; tento de novo no próximo commit.');
  });
  const currentApps = watching ? watchOrigin(env, firstApps) : () => firstApps;
  const shutdown = async () => {
    await currentApps().stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const mode = args.find((arg) => !arg.startsWith('--')) ?? 'up';
  await main(mode, !args.includes('--no-update'));
}

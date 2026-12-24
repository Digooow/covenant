#!/usr/bin/env node
/**
 * Sobe o Covenant inteiro no PC com um comando (`npm run local`), sem tocar no Neon:
 * Postgres (pgvector), Redis, Redpanda, MinIO e Mailpit no Docker, migrações no banco local,
 * API NestJS em :3100 e web Angular em :4300. `npm run local:down` para os contêineres.
 *
 * As portas fogem das que o CI usa no runner do mesmo PC (5432, 6379, 19092, 9000, 3000, 4200),
 * então jogar localmente e rodar o CI ao mesmo tempo não brigam por porta.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findExecutable } from './resolve-executable.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const ENV_FILE = path.join(REPO_ROOT, '.env');
const ENV_TEMPLATE = path.join(REPO_ROOT, '.env.example');
const COMPOSE_FILE = path.join(REPO_ROOT, 'infra', 'docker', 'docker-compose.yml');
const IS_WINDOWS = process.platform === 'win32';
const NPM_COMMAND = IS_WINDOWS ? 'npm.cmd' : 'npm';

export const LOCAL_PORTS = Object.freeze({
  POSTGRES_PORT: 5433,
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

const CORE_SERVICES = ['postgres', 'redis', 'redpanda', 'minio', 'mailpit'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PLACEHOLDER_PATTERN = /TROQUE_[A-Z0-9_]+/g;
const ENCRYPTION_KEY_PLACEHOLDER = 'TROQUE_CHAVE_AES_256_COM_NO_MINIMO_64_HEX_OU_32_CHARS';
const ENCRYPTION_KEY_BYTES = 32;
const LOCAL_SECRET_BYTES = 12;

/**
 * Só `.cmd`/`.bat` no Windows precisam de shell (o Node recusa executá-los direto). Um `.exe`
 * como o docker roda sem shell: com `shell: true` o cmd quebra o caminho em `C:\Program Files`.
 */
export function needsShell(command, platform = process.platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(command);
}

/** Troca cada `TROQUE_*` do template por um segredo aleatório, igual em todas as ocorrências. */
export function fillEnvTemplate(
  template,
  randomHex = (bytes) => randomBytes(bytes).toString('hex'),
) {
  const secrets = new Map();
  return template.replaceAll(PLACEHOLDER_PATTERN, (placeholder) => {
    if (!secrets.has(placeholder)) {
      const bytes =
        placeholder === ENCRYPTION_KEY_PLACEHOLDER ? ENCRYPTION_KEY_BYTES : LOCAL_SECRET_BYTES;
      secrets.set(placeholder, randomHex(bytes));
    }
    return secrets.get(placeholder);
  });
}

export function parseEnvFile(content) {
  const values = new Map();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const separator = line.indexOf('=');
    if (line.startsWith('#') || separator <= 0) continue;
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return values;
}

export function isLocalDatabaseUrl(url) {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Variáveis que a API, o Prisma e o Compose recebem: sempre os serviços do Docker, nunca o Neon. */
export function buildLocalEnv(fileValues) {
  const pick = (key, fallback) => fileValues.get(key) || fallback;
  const user = pick('POSTGRES_USER', 'covenant');
  const password = encodeURIComponent(pick('POSTGRES_PASSWORD', 'covenant_local'));
  const database = pick('POSTGRES_DB', 'covenant');
  const databaseUrl = `postgresql://${user}:${password}@127.0.0.1:${LOCAL_PORTS.POSTGRES_PORT}/${database}?schema=public`;
  const webOrigin = `http://127.0.0.1:${LOCAL_PORTS.WEB_PORT}`;
  const ports = Object.fromEntries(
    Object.entries(LOCAL_PORTS).map(([key, port]) => [key, String(port)]),
  );
  return {
    ...ports,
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

function runOrFail(command, args, env, label) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    env,
    stdio: 'inherit',
    shell: needsShell(command),
  });
  if (result.status !== 0) fail(`${label} falhou (código ${result.status ?? 'desconhecido'}).`);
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
  return ['compose', '--env-file', ENV_FILE, '-f', COMPOSE_FILE, ...rest];
}

function startInfrastructure(docker, env) {
  log(`Subindo ${CORE_SERVICES.join(', ')} no Docker...`);
  runOrFail(docker, composeArgs('up', '-d', '--wait', ...CORE_SERVICES), env, 'docker compose up');
  runOrFail(
    docker,
    composeArgs('run', '--rm', '--no-deps', 'minio-init'),
    env,
    'criação dos buckets do MinIO',
  );
}

function prepareWorkspace(env) {
  const steps = [
    [['run', 'build:shared'], 'build do @covenant/shared'],
    [['run', 'build:mcp'], 'build do @covenant/mcp'],
    [['run', 'prisma:generate', '--workspace=covenant-api'], 'prisma generate'],
    [['run', 'prisma:deploy', '--workspace=covenant-api'], 'migrações no Postgres local'],
  ];
  for (const [args, label] of steps) {
    log(`${label}...`);
    runOrFail(NPM_COMMAND, args, env, label);
  }
}

function startApps(env) {
  const webArgs = [
    '--port',
    String(LOCAL_PORTS.WEB_PORT),
    '--host',
    '127.0.0.1',
    '--proxy-config',
    'proxy.local.json',
  ];
  const children = [
    spawn(NPM_COMMAND, ['run', 'start:dev', '--workspace=covenant-api'], {
      cwd: REPO_ROOT,
      env,
      stdio: 'inherit',
      shell: needsShell(NPM_COMMAND),
    }),
    spawn(NPM_COMMAND, ['run', 'start', '--workspace=covenant-web', '--', ...webArgs], {
      cwd: REPO_ROOT,
      env,
      stdio: 'inherit',
      shell: needsShell(NPM_COMMAND),
    }),
  ];
  const stopAll = () => children.forEach((child) => child.exitCode === null && child.kill());
  children.forEach((child) => child.on('exit', stopAll));
  process.on('SIGINT', stopAll);
  process.on('SIGTERM', stopAll);
  log(
    `Jogo: http://127.0.0.1:${LOCAL_PORTS.WEB_PORT}  ·  API: http://127.0.0.1:${LOCAL_PORTS.API_PORT}/health/ready  ·  E-mails: http://127.0.0.1:${LOCAL_PORTS.MAILPIT_UI_PORT}`,
  );
  log('Ctrl+C para a API e a web; os contêineres continuam até `npm run local:down`.');
}

function main(mode) {
  ensureEnvFile();
  const fileValues = parseEnvFile(fs.readFileSync(ENV_FILE, 'utf8'));
  const env = { ...process.env, ...buildLocalEnv(fileValues) };
  if (!isLocalDatabaseUrl(env.DATABASE_URL))
    fail('Banco local inválido; abortando para não tocar no Neon.');
  const docker = resolveDocker();
  if (mode === 'down') {
    runOrFail(docker, composeArgs('stop', ...CORE_SERVICES), env, 'docker compose stop');
    return;
  }
  warnAboutRemoteDatabase(fileValues);
  startInfrastructure(docker, env);
  prepareWorkspace(env);
  startApps(env);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2] === 'down' ? 'down' : 'up');
}

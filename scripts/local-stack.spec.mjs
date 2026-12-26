import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  LOCAL_PORTS,
  buildLocalEnv,
  clearStaleWebViteCache,
  fillEnvTemplate,
  findBusyPorts,
  isLocalDatabaseUrl,
  needsShell,
  parseEnvFile,
} from './local-stack.mjs';

const fakeHex = (bytes) => 'a'.repeat(bytes * 2);

describe('local-stack', () => {
  it('preenche cada TROQUE_* com o mesmo segredo em todas as ocorrências', () => {
    const template = [
      'POSTGRES_PASSWORD=TROQUE_ESTA_SENHA_POSTGRES',
      'DATABASE_URL=postgresql://covenant:TROQUE_ESTA_SENHA_POSTGRES@localhost:5433/covenant',
      'APP_ENCRYPTION_KEY=TROQUE_CHAVE_AES_256_COM_NO_MINIMO_64_HEX_OU_32_CHARS',
    ].join('\n');
    const filled = parseEnvFile(fillEnvTemplate(template, fakeHex));
    assert.equal(filled.get('POSTGRES_PASSWORD'), 'a'.repeat(24));
    assert.ok(filled.get('DATABASE_URL').includes(`:${'a'.repeat(24)}@`));
    assert.equal(filled.get('APP_ENCRYPTION_KEY'), 'a'.repeat(64));
  });

  it('ignora comentários e linhas sem valor ao ler o .env', () => {
    const values = parseEnvFile('# comentário\nREDIS_URL=redis://x:1\n=vazio\nSEM_IGUAL');
    assert.deepEqual([...values.keys()], ['REDIS_URL']);
  });

  it('reconhece só bancos na própria máquina como locais', () => {
    assert.equal(isLocalDatabaseUrl('postgresql://127.0.0.1:5433/db'), true);
    assert.equal(isLocalDatabaseUrl('postgresql://localhost:5433/db'), true);
    assert.equal(isLocalDatabaseUrl('postgresql://ep-x.sa-east-1.aws.neon.tech/db'), false);
    assert.equal(isLocalDatabaseUrl('não é url'), false);
  });

  it('aponta API e Prisma para o Docker sem senha, mesmo com Neon e outra senha no .env', () => {
    const env = buildLocalEnv(
      new Map([
        ['POSTGRES_PASSWORD', 'outra'],
        ['DATABASE_URL', 'postgresql://ep-x.sa-east-1.aws.neon.tech/db'],
      ]),
    );
    assert.equal(
      env.DATABASE_URL,
      `postgresql://covenant@127.0.0.1:${LOCAL_PORTS.POSTGRES_PORT}/covenant?schema=public`,
    );
    assert.equal(env.DATABASE_URL_UNPOOLED, env.DATABASE_URL);
    assert.equal(env.POSTGRES_USER, 'covenant');
    assert.equal(env.POSTGRES_DB, 'covenant');
    assert.equal(env.REDIS_URL, `redis://127.0.0.1:${LOCAL_PORTS.REDIS_PORT}`);
    assert.equal(env.API_PORT, String(LOCAL_PORTS.API_PORT));
  });

  it('aponta só as portas ocupadas dos serviços que ainda não estão de pé', async () => {
    const taken = new Set([LOCAL_PORTS.POSTGRES_PORT, LOCAL_PORTS.REDIS_PORT]);
    const probe = (port) => Promise.resolve(taken.has(port));
    assert.deepEqual(await findBusyPorts(['postgres', 'mailpit'], probe), [
      LOCAL_PORTS.POSTGRES_PORT,
    ]);
    assert.deepEqual(await findBusyPorts([], probe), []);
  });

  it('não usa as portas do CI no runner do mesmo PC nem a do Postgres do infra:up', () => {
    const ciPorts = new Set([3000, 4200, 5432, 5433, 6379, 9000, 19092]);
    const clashes = Object.values(LOCAL_PORTS).filter((port) => ciPorts.has(port));
    assert.deepEqual(clashes, []);
  });

  it('roda o docker.exe sem shell no Windows, para o caminho com espaço não quebrar', () => {
    const docker = String.raw`C:\Program Files\Docker\Docker\resources\bin\docker.exe`;
    assert.equal(needsShell(docker, 'win32'), false);
    assert.equal(needsShell('npm.cmd', 'win32'), true);
    assert.equal(needsShell('npm', 'linux'), false);
    assert.equal(needsShell('/usr/bin/docker', 'linux'), false);
  });

  it('limpa apps/web/.angular/cache apenas quando existe, evitando @covenant/shared obsoleto', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-local-stack-'));
    try {
      assert.equal(clearStaleWebViteCache(tempRoot), false);
      const staleFile = path.join(
        tempRoot,
        'apps',
        'web',
        '.angular',
        'cache',
        'vite',
        'deps',
        '@covenant_shared.js',
      );
      fs.mkdirSync(path.dirname(staleFile), { recursive: true });
      fs.writeFileSync(staleFile, 'export {};');
      assert.equal(clearStaleWebViteCache(tempRoot), true);
      assert.equal(fs.existsSync(path.join(tempRoot, 'apps', 'web', '.angular', 'cache')), false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

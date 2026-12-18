import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ROW_STATUS, describeBatch, readLedger, runBatch } from './tripo-batch-run.mjs';
import { createTripoClient, readApiKey } from './tripo-client.mjs';
import {
  ALL_PHASES,
  LOD_PROFILES,
  buildPreviewPrompt,
  buildTaskBody,
  estimateCredits,
  loadPlan,
  lodOutputs,
  selectItems,
  validatePlan,
} from './tripo-plan.mjs';

const REAL_PLAN = loadPlan(path.join(import.meta.dirname, 'lote-vegetacao-v2.json'));

function tempPlan() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tripo-spec-'));
  const plan = structuredClone(REAL_PLAN);
  plan.itens = plan.itens.slice(0, 3);
  return { root, plan };
}

function writePreview(root, plan, id) {
  const dir = path.join(root, plan.fonte, 'previas');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.png`), 'png');
}

function fakeClient(calls) {
  return {
    uploadImage: (file) => {
      calls.push(['upload', path.basename(file)]);
      return Promise.resolve(`token-${calls.length}`);
    },
    createImageToModel: (body) => {
      calls.push(['create', body.input]);
      return Promise.resolve(`task-${calls.length}`);
    },
    getTask: (taskId) =>
      Promise.resolve({
        status: 'success',
        credits_consumed: 20,
        output: { model_url: `https://cdn.example/${taskId}.glb` },
      }),
    download: (url, dest) => {
      calls.push(['download', url]);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, 'glb');
      return Promise.resolve();
    },
  };
}

const quiet = { log: () => undefined, sleep: () => Promise.resolve() };

describe('plano do lote de vegetação', () => {
  it('é válido e cobre os três perfis em todas as classes', () => {
    assert.deepEqual(validatePlan(REAL_PLAN), []);
    for (const item of REAL_PLAN.itens) {
      const profiles = lodOutputs(REAL_PLAN, item).map((lod) => lod.perfil);
      assert.deepEqual(profiles, LOD_PROFILES);
    }
  });

  it('nasce com todas as prévias sem aprovação', () => {
    assert.ok(REAL_PLAN.itens.every((item) => item.previaAprovada === false));
  });

  it('acusa id repetido, classe sem orçamento e saída fora do padrão', () => {
    const plan = structuredClone(REAL_PLAN);
    plan.itens.push({
      ...plan.itens[0],
      classe: 'nada',
      saida: 'models/Errado',
    });
    const errors = validatePlan(plan);
    assert.ok(errors.some((error) => error.includes('id repetido')));
    assert.ok(errors.some((error) => error.includes('sem orçamento')));
    assert.ok(errors.some((error) => error.includes('fora do padrão')));
  });

  it('estima o custo pelo Studio e pelo teto da API', () => {
    const items = REAL_PLAN.itens.slice(0, 4);
    assert.deepEqual(estimateCredits(REAL_PLAN, items), {
      estudio: 60,
      apiTeto: 120,
    });
  });

  it('monta prompt de prévia e corpo da tarefa sem PBR e com uma geração', () => {
    const item = REAL_PLAN.itens[0];
    assert.match(buildPreviewPrompt(REAL_PLAN, item), /white background.*Subject: a tall/s);
    const body = buildTaskBody(REAL_PLAN, item, 'file_1');
    assert.equal(body.input, 'file_1');
    assert.equal(body.pbr, false);
    assert.equal(body.texture_quality, 'standard');
  });

  it('recusa ids que não estão no plano', () => {
    assert.throws(() => selectItems(REAL_PLAN, ['nao-existe']), /fora do plano/);
  });

  it('sem ids usa só a fase atual, a dos biomas verdes', () => {
    const green = new Set(['floresta', 'bosque', 'campo', 'campoFlorido', 'capimAlto']);
    const items = selectItems(REAL_PLAN, []);
    assert.equal(REAL_PLAN.faseAtual, 1);
    assert.equal(items.length, 19);
    assert.ok(items.every((item) => green.has(item.bioma)));
    assert.deepEqual(estimateCredits(REAL_PLAN, items), {
      estudio: 285,
      apiTeto: 570,
    });
  });

  it('escolhe outra fase ou todas, e recusa fase desconhecida', () => {
    assert.equal(selectItems(REAL_PLAN, [], 2).length, 8);
    assert.equal(selectItems(REAL_PLAN, [], ALL_PHASES).length, REAL_PLAN.itens.length);
    assert.throws(() => selectItems(REAL_PLAN, [], 9), /fase 9 fora do plano/);
  });

  it('acusa item sem fase válida e faseAtual fora de "fases"', () => {
    const plan = structuredClone(REAL_PLAN);
    plan.faseAtual = 7;
    plan.itens[0].fase = 3;
    const errors = validatePlan(plan);
    assert.ok(errors.some((error) => error.includes('faseAtual fora')));
    assert.ok(errors.some((error) => error.includes(`${plan.itens[0].id}: fase 3`)));
  });
});

describe('execução do lote', () => {
  it('só marca como pronto o item com prévia e aprovação', () => {
    const { root, plan } = tempPlan();
    const [semPrevia, naoAprovado, pronto] = plan.itens;
    writePreview(root, plan, naoAprovado.id);
    writePreview(root, plan, pronto.id);
    pronto.previaAprovada = true;
    const rows = describeBatch(plan, plan.itens, {}, root);
    assert.deepEqual(
      rows.map((row) => row.status),
      [ROW_STATUS.NO_PREVIEW, ROW_STATUS.NOT_APPROVED, ROW_STATUS.READY],
    );
    assert.equal(semPrevia.previaAprovada, false);
  });

  it('para antes de passar do teto de créditos', async () => {
    const { root, plan } = tempPlan();
    for (const item of plan.itens) {
      writePreview(root, plan, item.id);
      item.previaAprovada = true;
    }
    const calls = [];
    const rows = describeBatch(plan, plan.itens, {}, root);
    const ledger = {};
    const spent = await runBatch(fakeClient(calls), plan, rows, ledger, {
      ...quiet,
      root,
      maxCredits: 60,
    });
    assert.equal(spent, 40);
    assert.equal(calls.filter(([kind]) => kind === 'create').length, 2);
    assert.equal(Object.keys(readLedger(plan, root)).length, 2);
  });

  it('retoma a tarefa aberta sem criar outra', async () => {
    const { root, plan } = tempPlan();
    const item = plan.itens[0];
    const ledger = { [item.id]: { taskId: 'task-antiga' } };
    const calls = [];
    const rows = describeBatch(plan, [item], ledger, root);
    assert.equal(rows[0].status, ROW_STATUS.PENDING);
    await runBatch(fakeClient(calls), plan, rows, ledger, {
      ...quiet,
      root,
      maxCredits: 1,
    });
    assert.equal(calls.filter(([kind]) => kind === 'create').length, 0);
    assert.equal(describeBatch(plan, [item], ledger, root)[0].status, ROW_STATUS.DONE);
  });

  it('exige a chave no ambiente', () => {
    assert.throws(() => readApiKey({}), /TRIPO_API_KEY/);
    assert.equal(readApiKey({ TRIPO_API_KEY: ' k ' }), 'k');
  });

  it('fala com a API v3 com a chave só no cabeçalho e mostra o erro sem a chave', async () => {
    const seen = [];
    const fetchImpl = (url, init) => {
      seen.push([url, init.headers.Authorization]);
      const body = JSON.stringify({ code: 2010, message: 'saldo baixo' });
      return Promise.resolve(new Response(body, { status: 403 }));
    };
    const client = createTripoClient({ apiKey: 'segredo', fetchImpl });
    await assert.rejects(client.createImageToModel({ input: 'f' }), (error) => {
      assert.match(error.message, /código 2010\): saldo baixo/);
      assert.doesNotMatch(error.message, /segredo/);
      return true;
    });
    assert.deepEqual(seen, [
      ['https://openapi.tripo3d.com/v3/generation/image-to-model', 'Bearer segredo'],
    ]);
  });
});

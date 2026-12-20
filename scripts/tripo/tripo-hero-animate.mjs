// Refaz o rig e as animações de um herói pelo Tripo: rig v3.0 bípede e os presets de passos
// e pulo no mesmo esqueleto, tocando no lugar (sem root motion). Sem --confirmar só mostra o
// plano e o saldo; com --confirmar gasta créditos. O registro impede pagar duas vezes.
// Uso: node scripts/tripo/tripo-hero-animate.mjs <modelo-do-tripo.glb> [--confirmar] [--teto=100]
// Depois: node scripts/blender/hero-tripo-rig-pack.mjs <saida.glb> <empacotado.glb>
import fs from 'node:fs';
import path from 'node:path';
import { waitForTask, POLL_DEFAULTS } from './tripo-batch-run.mjs';
import { TRIPO_API, createTripoClient, readApiKey } from './tripo-client.mjs';

export const HERO_ANIMATION_PLAN = Object.freeze({
  rig: Object.freeze({
    model: 'v3.0-20260909',
    rig_type: 'biped',
    spec: 'tripo',
  }),
  presets: Object.freeze([
    'preset:idle',
    'preset:walk',
    'preset:run',
    'preset:jump',
    'preset:fall',
  ]),
  /** Exemplos da documentação do Tripo (não é tabela oficial): rig 25, cada preset 10. */
  estimate: Object.freeze({ rig: 25, perPreset: 10 }),
  defaultCap: 100,
  outDir: path.join('art-source', 'heroi', 'aventureiro-a-v3'),
  ledgerFile: 'registro-tripo.json',
});

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export function estimateHeroCredits(plan = HERO_ANIMATION_PLAN) {
  return plan.estimate.rig + plan.estimate.perPreset * plan.presets.length;
}

export function buildRigBody(input, plan = HERO_ANIMATION_PLAN) {
  return { input, ...plan.rig, out_format: 'glb' };
}

export function buildRetargetBody(rigTaskId, plan = HERO_ANIMATION_PLAN) {
  return {
    input: rigTaskId,
    animations: [...plan.presets],
    out_format: 'glb',
    export_with_geometry: true,
    animate_in_place: true,
  };
}

function readLedger(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

function saveLedger(file, ledger) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

async function ensureTask(client, ledger, key, create, options) {
  if (!ledger[key]) {
    ledger[key] = {
      taskId: await create(),
      criadoEm: new Date().toISOString(),
    };
    saveLedger(options.ledgerPath, ledger);
  }
  const task = await waitForTask(client, ledger[key].taskId, options);
  ledger[key].creditos = task.credits_consumed ?? null;
  saveLedger(options.ledgerPath, ledger);
  return task;
}

export async function runHeroAnimation(client, modelPath, options) {
  const ledger = readLedger(options.ledgerPath);
  await ensureTask(
    client,
    ledger,
    'rig',
    async () => client.createTask(TRIPO_API.RIG, buildRigBody(await client.uploadFile(modelPath))),
    options,
  );
  const animated = await ensureTask(
    client,
    ledger,
    'retarget',
    () => client.createTask(TRIPO_API.RETARGET, buildRetargetBody(ledger.rig.taskId)),
    options,
  );
  const outPath = path.join(path.dirname(options.ledgerPath), 'chr_heroi_tripo_v3_animado.glb');
  await client.download(animated.output.model_url, outPath);
  return { outPath, ledger };
}

async function main(argv) {
  const modelPath = argv.find((arg) => !arg.startsWith('--'));
  if (!modelPath || !fs.existsSync(modelPath)) {
    throw new Error('Informe o GLB do herói como o Tripo entregou (sem Draco).');
  }
  const cap = Number(argv.find((arg) => arg.startsWith('--teto='))?.slice(7) ?? '') || 0;
  const maxCredits = cap || HERO_ANIMATION_PLAN.defaultCap;
  const estimate = estimateHeroCredits();
  const client = createTripoClient({ apiKey: readApiKey() });
  const balance = await client.balance();
  console.log(`Saldo: ${JSON.stringify(balance)}`);
  console.log(
    `Plano: rig ${HERO_ANIMATION_PLAN.rig.model} + ${HERO_ANIMATION_PLAN.presets.join(', ')}`,
  );
  console.log(`Estimativa: ~${estimate} créditos (teto ${maxCredits})`);
  if (estimate > maxCredits) throw new Error('A estimativa passa do teto; nada foi gasto.');
  if (!argv.includes('--confirmar')) {
    console.log('Nada foi gasto. Rode de novo com --confirmar para gerar.');
    return;
  }
  const ledgerPath = path.join(
    REPO_ROOT,
    HERO_ANIMATION_PLAN.outDir,
    HERO_ANIMATION_PLAN.ledgerFile,
  );
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const result = await runHeroAnimation(client, modelPath, {
    ...POLL_DEFAULTS,
    sleep,
    ledgerPath,
  });
  console.log(`Pronto: ${result.outPath}`);
  console.log(
    `Créditos: rig ${result.ledger.rig.creditos}, presets ${result.ledger.retarget.creditos}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await main(process.argv.slice(2));
}

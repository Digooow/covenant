// Lote do Tripo a partir de um plano (padrão: scripts/tripo/lote-vegetacao-v2.json).
//
// Sem --run só mostra o que rodaria e o custo estimado (nada é gasto).
// Sem --ids, usa só os itens da fase atual do plano ("faseAtual"); --fase 2 ou --fase todas muda.
//   node scripts/tripo/tripo-batch.mjs                       # resumo da fase atual
//   node scripts/tripo/tripo-batch.mjs --prompts             # prompts das prévias 2D (Gemini)
//   node scripts/tripo/tripo-batch.mjs --ids a,b --run --max-credits 60
//
// Para gastar: prévia em art-source/<lote>/previas/<id>.png, "previaAprovada": true no plano,
// TRIPO_API_KEY no ambiente, --run e --max-credits. Os originais ficam em art-source/ (fora do git).
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createTripoClient, readApiKey } from './tripo-client.mjs';
import { ROW_STATUS, describeBatch, readLedger, runBatch } from './tripo-batch-run.mjs';
import {
  buildPreviewPrompt,
  estimateCredits,
  loadPlan,
  selectItems,
  validatePlan,
} from './tripo-plan.mjs';

const DEFAULT_PLAN = path.join(import.meta.dirname, 'lote-vegetacao-v2.json');

const CLI_OPTIONS = Object.freeze({
  plan: { type: 'string', default: DEFAULT_PLAN },
  ids: { type: 'string', default: '' },
  fase: { type: 'string', default: '' },
  run: { type: 'boolean', default: false },
  'max-credits': { type: 'string', default: '0' },
  prompts: { type: 'boolean', default: false },
});

function printPrompts(plan, items) {
  for (const item of items) {
    console.log(`## ${item.id} (${item.bioma}, ${item.classe}, ${item.alturaM} m)`);
    console.log(`${buildPreviewPrompt(plan, item)}\n`);
  }
}

function printSummary(plan, rows) {
  for (const row of rows) {
    console.log(`${row.status.padEnd(20)} ${row.item.id.padEnd(32)} ${row.item.classe}`);
  }
  const ready = rows.filter((row) => row.status === ROW_STATUS.READY).map((row) => row.item);
  const all = estimateCredits(
    plan,
    rows.map((row) => row.item),
  );
  const now = estimateCredits(plan, ready);
  console.log(`\nItens: ${rows.length}. Prontos para gerar agora: ${ready.length}.`);
  console.log(`Seleção: ~${all.estudio} créditos no Studio (H3.0) ou até ${all.apiTeto} na API.`);
  console.log(`Prontos agora: até ${now.apiTeto} créditos na API.`);
}

async function spend(plan, rows, ledger, maxCredits) {
  if (!Number.isFinite(maxCredits) || maxCredits <= 0)
    throw new Error('Use --max-credits com o teto aprovado para este lote.');
  const client = createTripoClient({ apiKey: readApiKey() });
  const before = await client.balance();
  console.log(`Saldo da API antes: ${before.balance} créditos (reservado: ${before.frozen}).`);
  if (before.balance < Math.min(maxCredits, plan.padrao.creditosApiTeto)) {
    throw new Error('Saldo da API insuficiente para o primeiro item.');
  }
  const spent = await runBatch(client, plan, rows, ledger, { maxCredits });
  const after = await client.balance();
  console.log(`Gasto nesta rodada: ${spent}. Saldo da API depois: ${after.balance}.`);
}

async function main() {
  const { values } = parseArgs({ options: CLI_OPTIONS });
  const plan = loadPlan(values.plan);
  const errors = validatePlan(plan);
  if (errors.length > 0) throw new Error(`Plano inválido:\n- ${errors.join('\n- ')}`);
  const ids = values.ids.split(',').filter(Boolean);
  const items = selectItems(plan, ids, values.fase || plan.faseAtual);
  if (values.prompts) {
    printPrompts(plan, items);
    return;
  }
  const ledger = readLedger(plan);
  const rows = describeBatch(plan, items, ledger);
  printSummary(plan, rows);
  if (values.run) await spend(plan, rows, ledger, Number(values['max-credits']));
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

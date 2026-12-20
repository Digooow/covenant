// Execução do lote: decide o que pode rodar, gera em sequência, guarda o registro e
// nunca cria uma segunda tarefa para um item que já tem tarefa aberta ou modelo baixado.
import fs from 'node:fs';
import path from 'node:path';
import { isTerminalFailure, TASK_STATUS } from './tripo-client.mjs';
import {
  PLAN_FILES,
  REPO_ROOT,
  buildTaskBody,
  findPreview,
  sourceDir,
  sourceModelPath,
  sourceRenderPath,
} from './tripo-plan.mjs';

export const ROW_STATUS = Object.freeze({
  READY: 'pronto',
  NO_PREVIEW: 'sem-previa',
  NOT_APPROVED: 'previa-nao-aprovada',
  DONE: 'ja-gerado',
  PENDING: 'tarefa-aberta',
});

export const POLL_DEFAULTS = Object.freeze({ intervalMs: 10_000, timeoutMs: 20 * 60_000 });

const ledgerPath = (plan, root) => path.join(sourceDir(plan, root), PLAN_FILES.LEDGER);

export function readLedger(plan, root = REPO_ROOT) {
  const file = ledgerPath(plan, root);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

export function writeLedger(plan, ledger, root = REPO_ROOT) {
  const file = ledgerPath(plan, root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

function rowStatus(plan, item, ledger, preview, root) {
  if (fs.existsSync(sourceModelPath(plan, item, root))) return ROW_STATUS.DONE;
  if (ledger[item.id]?.taskId) return ROW_STATUS.PENDING;
  if (!preview) return ROW_STATUS.NO_PREVIEW;
  if (item.previaAprovada !== true) return ROW_STATUS.NOT_APPROVED;
  return ROW_STATUS.READY;
}

export function describeBatch(plan, items, ledger, root = REPO_ROOT) {
  return items.map((item) => {
    const preview = findPreview(plan, item, root);
    return { item, preview, status: rowStatus(plan, item, ledger, preview, root) };
  });
}

export async function waitForTask(
  client,
  taskId,
  options,
  deadline = Date.now() + options.timeoutMs,
) {
  if (Date.now() >= deadline) {
    throw new Error(`tarefa ${taskId} passou do tempo; rode de novo para continuar esperando`);
  }
  const task = await client.getTask(taskId);
  if (task.status === TASK_STATUS.SUCCESS) return task;
  if (isTerminalFailure(task.status)) {
    throw new Error(`tarefa ${taskId} terminou como ${task.status}: ${task.error_message ?? ''}`);
  }
  await options.sleep(options.intervalMs);
  return waitForTask(client, taskId, options, deadline);
}

async function startTask(client, plan, item, preview) {
  const fileToken = await client.uploadImage(preview);
  return client.createImageToModel(buildTaskBody(plan, item, fileToken));
}

async function finishTask(client, plan, item, task, root) {
  await client.download(task.output.model_url, sourceModelPath(plan, item, root));
  if (task.output.rendered_image_url) {
    await client.download(task.output.rendered_image_url, sourceRenderPath(plan, item, root));
  }
}

export async function runRow(client, plan, row, ledger, options) {
  const { root = REPO_ROOT } = options;
  const entry = ledger[row.item.id] ?? {};
  if (!entry.taskId) {
    entry.taskId = await startTask(client, plan, row.item, row.preview);
    entry.criadoEm = new Date().toISOString();
    ledger[row.item.id] = entry;
    writeLedger(plan, ledger, root);
  }
  const task = await waitForTask(client, entry.taskId, options);
  await finishTask(client, plan, row.item, task, root);
  entry.creditos = task.credits_consumed ?? plan.padrao.creditosApiTeto;
  entry.concluidoEm = new Date().toISOString();
  writeLedger(plan, ledger, root);
  return entry.creditos;
}

function runnable(rows) {
  return rows.filter((row) => row.status === ROW_STATUS.READY || row.status === ROW_STATUS.PENDING);
}

async function runFrom(client, plan, queue, ledger, state) {
  const [row, ...rest] = queue;
  if (!row) return state.spent;
  const isNew = row.status === ROW_STATUS.READY;
  if (isNew && state.spent + plan.padrao.creditosApiTeto > state.maxCredits) {
    state.log(`[parado] ${row.item.id}: passaria do teto de ${state.maxCredits} créditos`);
    return state.spent;
  }
  const credits = await runRow(client, plan, row, ledger, state);
  state.spent += isNew ? credits : 0;
  state.log(
    `[ok] ${row.item.id}: ${credits} créditos (total do lote nesta rodada: ${state.spent})`,
  );
  return runFrom(client, plan, rest, ledger, state);
}

export function runBatch(client, plan, rows, ledger, options) {
  const state = {
    log: console.log,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    ...POLL_DEFAULTS,
    ...options,
    spent: 0,
  };
  return runFrom(client, plan, runnable(rows), ledger, state);
}

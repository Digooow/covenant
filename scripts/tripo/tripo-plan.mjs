// Leitura e validação do plano de lote do Tripo (ex.: lote-vegetacao-v2.json).
// Funções puras: nada aqui fala com a rede nem gasta crédito.
import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export const PLAN_FILES = Object.freeze({
  PREVIEW_DIR: 'previas',
  PREVIEW_EXTENSIONS: Object.freeze(['.png', '.jpg', '.jpeg', '.webp']),
  MODEL_EXTENSION: '.glb',
  RENDER_EXTENSION: '.webp',
  LEDGER: 'registro.json',
});

export const LOD_PROFILES = Object.freeze(['ultra', 'balanced', 'lite']);

const ID_PATTERN = /^[a-zA-Z0-9-]+$/;
const OUTPUT_PATTERN = /^models\/env\/[a-z-]+\/env_[a-z-]+(_[a-z0-9-]+)?$/;
const REQUIRED_ITEM_FIELDS = Object.freeze([
  'id',
  'bioma',
  'tipo',
  'classe',
  'alturaM',
  'saida',
  'previa',
]);

export function loadPlan(planPath) {
  return JSON.parse(fs.readFileSync(planPath, 'utf8'));
}

function validateItem(plan, item, seen) {
  const errors = [];
  for (const field of REQUIRED_ITEM_FIELDS) {
    if (item[field] === undefined || item[field] === '') errors.push(`${item.id}: falta ${field}`);
  }
  if (!ID_PATTERN.test(item.id ?? '')) errors.push(`${item.id}: id inválido`);
  if (seen.has(item.id)) errors.push(`${item.id}: id repetido`);
  if (!plan.classes?.[item.classe]) errors.push(`${item.id}: classe ${item.classe} sem orçamento`);
  if (!OUTPUT_PATTERN.test(item.saida ?? ''))
    errors.push(`${item.id}: saída fora do padrão doc 30 §7`);
  if (typeof item.alturaM !== 'number' || item.alturaM <= 0)
    errors.push(`${item.id}: altura inválida`);
  seen.add(item.id);
  return errors;
}

function validateClass(name, lods) {
  const profiles = (lods ?? []).map((lod) => lod.perfil);
  const missing = LOD_PROFILES.filter((profile) => !profiles.includes(profile));
  return missing.map((profile) => `classe ${name}: falta o perfil ${profile}`);
}

export function validatePlan(plan) {
  const errors = [];
  if (!plan?.fonte || !plan?.saidaWeb || !plan?.padrao)
    errors.push('plano sem fonte, saidaWeb ou padrao');
  for (const [name, lods] of Object.entries(plan?.classes ?? {})) {
    errors.push(...validateClass(name, lods));
  }
  const seen = new Set();
  for (const item of plan?.itens ?? []) errors.push(...validateItem(plan, item, seen));
  return errors;
}

export function selectItems(plan, ids) {
  if (!ids || ids.length === 0) return [...plan.itens];
  const unknown = ids.filter((id) => !plan.itens.some((item) => item.id === id));
  if (unknown.length > 0) throw new Error(`ids fora do plano: ${unknown.join(', ')}`);
  return plan.itens.filter((item) => ids.includes(item.id));
}

export function sourceDir(plan, root = REPO_ROOT) {
  return path.join(root, plan.fonte);
}

export function sourceModelPath(plan, item, root = REPO_ROOT) {
  return path.join(sourceDir(plan, root), `${item.id}${PLAN_FILES.MODEL_EXTENSION}`);
}

export function sourceRenderPath(plan, item, root = REPO_ROOT) {
  return path.join(sourceDir(plan, root), `${item.id}${PLAN_FILES.RENDER_EXTENSION}`);
}

export function findPreview(plan, item, root = REPO_ROOT) {
  const dir = path.join(sourceDir(plan, root), PLAN_FILES.PREVIEW_DIR);
  const candidates = PLAN_FILES.PREVIEW_EXTENSIONS.map((ext) => path.join(dir, `${item.id}${ext}`));
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

export function estimateCredits(plan, items) {
  return {
    estudio: items.length * plan.padrao.creditosEstudio,
    apiTeto: items.length * plan.padrao.creditosApiTeto,
  };
}

export function buildPreviewPrompt(plan, item) {
  return `${plan.estilo.bloco} Subject: ${item.previa}. Avoid: ${plan.estilo.negativo}.`;
}

export function buildTaskBody(plan, item, fileToken) {
  const settings = { ...plan.padrao, ...item.tripo };
  return {
    input: fileToken,
    model: settings.model,
    texture: settings.texture,
    pbr: settings.pbr,
    texture_quality: settings.textureQuality,
    delight: settings.delight,
  };
}

export function lodOutputs(plan, item, root = REPO_ROOT) {
  return plan.classes[item.classe].map((lod) => ({
    ...lod,
    file: path.join(
      root,
      plan.saidaWeb,
      `${item.saida}-${lod.perfil}${PLAN_FILES.MODEL_EXTENSION}`,
    ),
  }));
}

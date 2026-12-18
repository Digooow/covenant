// Transforma os originais de um lote do Tripo (art-source/<lote>/<id>.glb) nos LODs web
// (ultra / balanced / lite) com o orçamento da classe de cada item no plano (doc 30 §4).
// Não gasta crédito: só Blender + gltfpack locais.
// Uso: node scripts/blender/rebuild-tripo-vegetation.mjs [plano.json] [filtro-id]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findExecutable } from '../resolve-executable.mjs';
import { lodOutputs, loadPlan, sourceModelPath, validatePlan } from '../tripo/tripo-plan.mjs';
import { buildTripoLod } from './tripo-lod-lib.mjs';

const DEFAULT_PLAN = path.resolve(import.meta.dirname, '..', 'tripo', 'lote-vegetacao-v2.json');

function buildItem(blenderExe, tmpDir, plan, item) {
  const srcPath = sourceModelPath(plan, item);
  if (!fs.existsSync(srcPath)) {
    console.log(`[pulado]    ${item.id}: original ainda não baixado`);
    return false;
  }
  for (const lod of lodOutputs(plan, item)) {
    buildTripoLod(blenderExe, tmpDir, {
      srcPath,
      outPath: lod.file,
      directTris: lod.tris,
      packTris: lod.tris,
      texSize: lod.tex,
      webpQuality: lod.webp,
      label: `${item.id}-${lod.perfil}`,
    });
  }
  return true;
}

function main() {
  const planPath = process.argv[2] ?? DEFAULT_PLAN;
  const filter = process.argv[3] ?? '';
  const plan = loadPlan(planPath);
  const errors = validatePlan(plan);
  if (errors.length > 0) throw new Error(`Plano inválido:\n- ${errors.join('\n- ')}`);
  const blenderExe = findExecutable('blender');
  if (!blenderExe) throw new Error('Blender não encontrado.');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-vegetacao-'));
  try {
    const items = plan.itens.filter((item) => item.id.includes(filter));
    const built = items.filter((item) => buildItem(blenderExe, tmpDir, plan, item));
    console.log(`\n${built.length} de ${items.length} itens com LODs gerados.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();

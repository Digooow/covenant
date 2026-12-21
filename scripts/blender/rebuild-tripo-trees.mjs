// Regera os 56 GLBs (4 níveis de detalhe, doc 35) das 14 árvores originais do Tripo AI em art-source/tripo-arvores/v1/
// usando pipeline híbrido fiel (Decimate com UV preservado quando topologia permite, ou
// gltfpack -sa + bake Cycles EMIT sem sombra + transferência de normais do original).
// Uso: node scripts/blender/rebuild-tripo-trees.mjs [filtro-especie] [--tier=far]
// (--tier gera só um nível, sem refazer os outros arquivos.)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findExecutable } from '../resolve-executable.mjs';
import { buildTripoLod } from './tripo-lod-lib.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const SRC_DIR = path.join(REPO_ROOT, 'art-source', 'tripo-arvores', 'v1');
const OUT_DIR = path.join(
  REPO_ROOT,
  'apps',
  'web',
  'public',
  'assets',
  'game',
  'models',
  'env',
  'arvores',
);

const TIERS = [
  { name: 'ultra', directTris: 14000, packTris: 14000, texSize: 1024, webpQuality: 92 },
  { name: 'balanced', directTris: 6500, packTris: 6500, texSize: 1024, webpQuality: 88 },
  { name: 'lite', directTris: 2400, packTris: 2400, texSize: 512, webpQuality: 84 },
  // Nível "longe" do doc 35: árvore de fundo, vista a centenas de metros.
  { name: 'far', directTris: 600, packTris: 600, texSize: 256, webpQuality: 80 },
];

const SPECIES = [
  '00-carvalho',
  '01-jovem-fino',
  '02-muda',
  '03-retorcido',
  '04-raizes',
  '05-bordo-misto',
  '06-ipe-amarelo',
  '07-ipe-roxo',
  '08-cerejeira',
  '09-betula',
  '10-pinheiro',
  '11-salgueiro',
  '12-acacia',
  '13-gigante',
];

function buildOneTree(blenderExe, tmpDir, entry, tier) {
  const slug = entry.replace(/^\d+-/, '');
  buildTripoLod(blenderExe, tmpDir, {
    srcPath: path.join(SRC_DIR, `${entry}.glb`),
    outPath: path.join(OUT_DIR, `env_arvore_${slug}-${tier.name}.glb`),
    directTris: tier.directTris,
    packTris: tier.packTris,
    texSize: tier.texSize,
    webpQuality: tier.webpQuality,
    label: `${slug}-${tier.name}`,
  });
}

function main() {
  const args = process.argv.slice(2);
  const tierArg = args.find((arg) => arg.startsWith('--tier='))?.slice('--tier='.length);
  const filter = args.find((arg) => !arg.startsWith('--')) ?? '';
  const tiers = tierArg ? TIERS.filter((tier) => tier.name === tierArg) : TIERS;
  if (tiers.length === 0) throw new Error(`Tier desconhecido: ${tierArg}`);
  const blenderExe = findExecutable('blender');
  if (!blenderExe) throw new Error('Blender não encontrado.');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-trees-'));
  try {
    const list = filter ? SPECIES.filter((s) => s.includes(filter)) : SPECIES;
    for (const entry of list) {
      for (const tier of tiers) {
        buildOneTree(blenderExe, tmpDir, entry, tier);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  encodePngRgba,
  loadAtlasPalette,
  quantizePngBuffer,
  validateGameAssetsManifest,
  verifyPngPaletteBuffer,
} from './game-assets-gate.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('Suite 9 — Game Assets Pipeline Gate (ATLAS-82 Palette, PNG Quantizer & Manifest)', () => {
  const palette = loadAtlasPalette();
  assert.equal(palette.entries.length, 82);
  assert.equal(palette.hexSet.has('#16121c'), true);
  assert.equal(palette.hexSet.has('#000000'), false);
  assert.equal(palette.hexSet.has('#ffffff'), false);

  const paletteTexturePath = path.join(
    REPO_ROOT,
    'apps',
    'web',
    'public',
    'assets',
    'game',
    'textures',
    'atlas-paleta.png',
  );
  const textureAudit = verifyPngPaletteBuffer(fs.readFileSync(paletteTexturePath), {
    allowAlpha: false,
    palette,
  });
  assert.equal(textureAudit.ok, true, 'atlas-paleta.png must contain only ATLAS-82 colors');
  assert.equal(textureAudit.partialAlphaCount, 0);

  const synthetic = Buffer.from([255, 0, 0, 255, 10, 20, 30, 120, 200, 180, 90, 220, 0, 0, 0, 0]);
  const rawPng = encodePngRgba(2, 2, synthetic);
  const preCheck = verifyPngPaletteBuffer(rawPng, {
    allowAlpha: false,
    palette,
  });
  assert.equal(preCheck.ok, false);

  const quantizedPng = quantizePngBuffer(rawPng, {
    allowAlpha: false,
    palette,
  });
  const postCheck = verifyPngPaletteBuffer(quantizedPng, {
    allowAlpha: false,
    palette,
  });
  assert.equal(postCheck.ok, true);
  assert.equal(postCheck.offPaletteCount, 0);
  assert.equal(postCheck.partialAlphaCount, 0);
  assert.equal(postCheck.opaqueCount, 2);

  const manifestErrors = validateGameAssetsManifest();
  assert.deepEqual(manifestErrors, []);

  const boneProbeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-bones-'));
  const boneProbe = (maxBones) => {
    const manifestPath = path.join(boneProbeDir, `manifest-${maxBones ?? 'padrao'}.json`);
    const entry = {
      id: 'chr_heroi_tripo_rig',
      license: 'proprietario',
      files: ['models/heroi/chr_heroi_aventureiro-a.glb'],
      ...(maxBones ? { maxBones } : {}),
    };
    fs.writeFileSync(manifestPath, JSON.stringify({ assets: [entry] }));
    return validateGameAssetsManifest(
      manifestPath,
      path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game'),
    );
  };
  assert.match(boneProbe(undefined).join('\n'), /excede 64 ossos \(78\)/);
  assert.deepEqual(boneProbe(80), []);
  fs.rmSync(boneProbeDir, { recursive: true, force: true });

  const audioDir = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game', 'audio');
  const audioFiles = fs
    .readdirSync(audioDir)
    .filter((f) => f.endsWith('.mp3'))
    .sort((a, b) => a.localeCompare(b));
  const gameManifest = JSON.parse(
    fs.readFileSync(path.join(audioDir, '..', 'asset-manifest.json'), 'utf8'),
  );
  const manifestAudioFiles = JSON.stringify(gameManifest)
    .match(/audio\/[\w.-]+\.mp3/g)
    .map((entry) => entry.slice('audio/'.length))
    .sort((a, b) => a.localeCompare(b));
  assert.ok(
    audioFiles.length >= 9,
    'Os 9 temas MP3 autorais originais devem continuar em assets/game/audio/',
  );
  assert.deepEqual(
    audioFiles,
    manifestAudioFiles,
    'Cada MP3 em assets/game/audio/ deve estar registrado no asset-manifest.json (e vice-versa)',
  );

  const characterKitDir = path.join(
    REPO_ROOT,
    'apps',
    'web',
    'public',
    'assets',
    'game',
    'models',
    'kit',
  );
  const characterKitFiles = fs
    .readdirSync(characterKitDir, { recursive: true })
    .map((entry) => String(entry).replaceAll('\\', '/'))
    .filter((entry) => entry.endsWith('.glb'))
    .sort((a, b) => a.localeCompare(b));
  const manifestKitFiles = (JSON.stringify(gameManifest).match(/models\/kit\/[\w./-]+\.glb/g) ?? [])
    .map((entry) => entry.slice('models/kit/'.length))
    .sort((a, b) => a.localeCompare(b));
  assert.deepEqual(
    characterKitFiles,
    manifestKitFiles,
    'Cada GLB do kit de personagem em assets/game/models/kit/ deve estar no asset-manifest.json (e vice-versa)',
  );

  const uiGateSource = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'ui-quality-gate.mjs'),
    'utf8',
  );
  const e2eFixtureSource = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'web', 'e2e', 'bff-e2e-fixture.ts'),
    'utf8',
  );
  assert.equal(uiGateSource.includes("'.mp3': 'audio/mpeg'"), true);
  assert.equal(e2eFixtureSource.includes("'.mp3': 'audio/mpeg'"), true);
});

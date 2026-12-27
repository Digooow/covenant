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
  assert.equal(uiGateSource.includes("'.ktx2': 'image/ktx2'"), true);
  assert.equal(e2eFixtureSource.includes("'.ktx2': 'image/ktx2'"), true);
});

function rotateByQuat(q, v) {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const uvx = qy * vz - qz * vy;
  const uvy = qz * vx - qx * vz;
  const uvz = qx * vy - qy * vx;
  return [
    vx + 2 * (qw * uvx + qy * uvz - qz * uvy),
    vy + 2 * (qw * uvy + qz * uvx - qx * uvz),
    vz + 2 * (qw * uvz + qx * uvy - qy * uvx),
  ];
}

test('Suite 9b — Herói Tripo Aventureiro A sem root motion horizontal e com loops a partir de t=0', () => {
  const heroPath = path.join(
    REPO_ROOT,
    'apps',
    'web',
    'public',
    'assets',
    'game',
    'models',
    'heroi',
    'chr_heroi_aventureiro-a.glb',
  );
  const buf = fs.readFileSync(heroPath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen + 8;
  const arm = gltf.nodes.find((n) => n.name === 'Armature');
  const boneRoot = gltf.nodes.find((n) => n.name === 'BoneRoot');
  const hipIdx = gltf.nodes.findIndex((n) => n.name === 'Hip');
  assert.ok(arm && boneRoot && hipIdx >= 0);

  const animNames = new Set((gltf.animations ?? []).map((a) => a.name));
  for (const required of ['idle', 'walk', 'run', 'sprint', 'jump']) {
    assert.equal(animNames.has(required), true, `Animação ${required} ausente no herói`);
  }

  for (const anim of gltf.animations) {
    const ch = anim.channels.find(
      (c) => c.target.node === hipIdx && c.target.path === 'translation',
    );
    assert.ok(ch, `Canal Hip.translation ausente em ${anim.name}`);
    const sampler = anim.samplers[ch.sampler];
    const inAcc = gltf.accessors[sampler.input];
    const outAcc = gltf.accessors[sampler.output];
    assert.equal(inAcc.min[0], 0, `${anim.name} precisa começar em t=0`);
    const base =
      binOff + (gltf.bufferViews[outAcc.bufferView].byteOffset ?? 0) + (outAcc.byteOffset ?? 0);
    const pts = [];
    for (let i = 0; i < outAcc.count; i += 1) {
      const local = [0, 1, 2].map((k) => buf.readFloatLE(base + (i * 3 + k) * 4));
      const rotated = rotateByQuat(boneRoot.rotation, local);
      const pArm = [
        boneRoot.translation[0] + rotated[0],
        boneRoot.translation[1] + rotated[1],
        boneRoot.translation[2] + rotated[2],
      ];
      pts.push(rotateByQuat(arm.rotation, pArm).map((c) => c * arm.scale[0]));
    }
    const maxRadiusXZ = Math.max(...pts.map((p) => Math.hypot(p[0], p[2])));
    assert.ok(
      maxRadiusXZ <= 0.25,
      `${anim.name} tem deslocamento horizontal excessivo (${maxRadiusXZ} m)`,
    );
    const seamDist = Math.hypot(
      pts[0][0] - pts.at(-1)[0],
      pts[0][1] - pts.at(-1)[1],
      pts[0][2] - pts.at(-1)[2],
    );
    assert.ok(seamDist <= 0.01, `${anim.name} tem salto na emenda de loop (${seamDist} m)`);
  }
});

const FORBIDDEN_BABYLON_CDN_HOSTS = new Set(['cdn.babylonjs.com', 'preview.babylonjs.com']);
const HTTP_URL_REGEX = /https?:\/\/[^\s'"`)]+/g;

function hasForbiddenBabylonCdnUrl(content) {
  const matches = content.match(HTTP_URL_REGEX) ?? [];
  return matches.some((rawUrl) => {
    try {
      return FORBIDDEN_BABYLON_CDN_HOSTS.has(new URL(rawUrl).hostname);
    } catch {
      return false;
    }
  });
}

test('Suite 18 — Self-hosted WebGPU & KTX2 decoders (ADR-0001 / MEL-28): zero Babylon CDN URLs', () => {
  const syncSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'sync-draco-assets.mjs'), 'utf8');
  for (const token of [
    'draco_decoder_gltf.wasm',
    'HavokPhysics.wasm',
    'babylon-webgpu',
    'glslang.wasm',
    'twgsl.wasm',
    'babylon.ktx2Decoder.js',
    'msc_basis_transcoder.wasm',
    'zstddec.wasm',
  ]) {
    assert.ok(syncSrc.includes(token), `sync-draco-assets.mjs must self-host ${token}`);
  }
  const cdnFindings = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!/\.(ts|js|mjs|html|scss)$/.test(entry.name)) continue;
      const content = fs.readFileSync(abs, 'utf8');
      if (hasForbiddenBabylonCdnUrl(content)) {
        cdnFindings.push(path.relative(REPO_ROOT, abs));
      }
    }
  };
  walk(path.join(REPO_ROOT, 'apps', 'web', 'src'));
  assert.deepEqual(cdnFindings, [], `External Babylon CDN references found: ${cdnFindings}`);
});

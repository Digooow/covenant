import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectGlbBuffer, inspectWorkspaceGlbAsset } from './glb-inspector.service.js';
import {
  generateProceduralTextureAsset,
  inspectTextureDirectory,
} from './texture-toolkit.service.js';
import { runAllowlistedWorkspaceCheck } from './workspace-runner.service.js';
import { resolveSafeWorkspacePath } from '../utils/path-sandbox.util.js';

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-mcp-edge-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'apps/web/public/assets/textures'), { recursive: true });
  return dir;
}

function buildGlb(
  json: Record<string, unknown>,
  options?: { version?: number; chunkType?: number },
) {
  const rawJson = JSON.stringify(json);
  const paddedLen = Math.ceil(Buffer.byteLength(rawJson) / 4) * 4;
  const buf = Buffer.alloc(20 + paddedLen, 0x20);
  buf.writeUInt32LE(0x46546c67, 0);
  buf.writeUInt32LE(options?.version ?? 2, 4);
  buf.writeUInt32LE(buf.byteLength, 8);
  buf.writeUInt32LE(paddedLen, 12);
  buf.writeUInt32LE(options?.chunkType ?? 0x4e4f534a, 16);
  buf.write(rawJson, 20, 'utf8');
  return buf;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const target = tempDirs.pop();
    if (target) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }
});

describe('MCP services edge cases', () => {
  it('rejects null bytes and empty relative paths in path-sandbox', () => {
    const repoRoot = createTempRepo();
    expect(() => resolveSafeWorkspacePath({ repoRoot, relativePath: '   ' })).toThrow(/non-empty/i);
    expect(() => resolveSafeWorkspacePath({ repoRoot, relativePath: 'a\0b.txt' })).toThrow(
      /non-empty/i,
    );
  });

  it('rejects symlink escapes outside repository root when symlink creation is permitted', () => {
    const repoRoot = createTempRepo();
    const outsideDir = createTempRepo();
    const outsideFile = path.join(outsideDir, 'secret.txt');
    fs.writeFileSync(outsideFile, 'secret', 'utf8');
    const linkPath = path.join(repoRoot, 'apps/web/public/assets/escape.txt');
    try {
      fs.symlinkSync(outsideFile, linkPath);
    } catch {
      return;
    }
    expect(() =>
      resolveSafeWorkspacePath({ repoRoot, relativePath: 'apps/web/public/assets/escape.txt' }),
    ).toThrow(/escapes/i);
  });

  it('validates GLB version, chunk type, over-budget geometry, and bone warnings', () => {
    expect(() =>
      inspectGlbBuffer('v1.glb', buildGlb({ asset: { version: '1.0' } }, { version: 1 })),
    ).toThrow(/unsupported glb version/i);
    expect(() =>
      inspectGlbBuffer(
        'badchunk.glb',
        buildGlb({ asset: { version: '2.0' } }, { chunkType: 0x004e4942 }),
      ),
    ).toThrow(/not json/i);

    const truncated = buildGlb({ asset: { version: '2.0' } });
    truncated.writeUInt32LE(99_999, 12);
    expect(() => inspectGlbBuffer('trunc.glb', truncated)).toThrow(/exceeds file size/i);

    const heavy = buildGlb({
      asset: { version: '2.0', generator: 'blender' },
      accessors: [{ count: 243_000 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      images: [{ mimeType: 'image/png' }],
      skins: [{ joints: Array.from({ length: 65 }, (_, i) => i) }],
    });
    const report = inspectGlbBuffer('heavy.glb', heavy);
    expect(report.budgetStatus).toBe('over-budget');
    expect(report.maxJointsPerSkin).toBe(65);
    expect(report.recommendations.length).toBeGreaterThanOrEqual(4);

    const repoRoot = createTempRepo();
    fs.mkdirSync(path.join(repoRoot, 'apps/web/public/assets/dir.glb'), { recursive: true });
    expect(() => inspectWorkspaceGlbAsset(repoRoot, 'apps/web/public/assets/dir.glb')).toThrow(
      /not a file/i,
    );
  });

  it('audits PNG and KTX2 dimensions, flags NPOT/oversized textures, and blocks bad procedural writes', () => {
    const repoRoot = createTempRepo();
    const texDir = path.join(repoRoot, 'apps/web/public/assets/textures');
    const png = Buffer.alloc(24);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(3000, 16);
    png.writeUInt32BE(1024, 20);
    fs.writeFileSync(path.join(texDir, 'npot.png'), png);

    const ktx = Buffer.alloc(28);
    ktx.writeUInt32BE(0xab4b5458, 0);
    ktx.writeUInt32LE(512, 20);
    ktx.writeUInt32LE(512, 24);
    fs.writeFileSync(path.join(texDir, 'valid.ktx2'), ktx);

    const audit = inspectTextureDirectory(repoRoot, 'apps/web/public/assets/textures');
    const npotEntry = audit.entries.find((e) => e.file.endsWith('npot.png'));
    const ktxEntry = audit.entries.find((e) => e.file.endsWith('valid.ktx2'));
    expect(npotEntry?.powerOfTwo).toBe(false);
    expect(npotEntry?.warnings.some((w) => w.includes('non-power-of-two'))).toBe(true);
    expect(npotEntry?.warnings.some((w) => w.includes('2048px'))).toBe(true);
    expect(ktxEntry?.powerOfTwo).toBe(true);
    expect(ktxEntry?.warnings).toEqual([]);

    expect(() =>
      generateProceduralTextureAsset({
        repoRoot,
        pattern: 'grid',
        size: 128,
        primaryHex: 'bad',
        secondaryHex: '#000000',
      }),
    ).toThrow(/hex color/i);

    expect(() =>
      generateProceduralTextureAsset({
        repoRoot,
        pattern: 'checker-uv',
        size: 128,
        primaryHex: '#112233',
        secondaryHex: '#445566',
        outputRelativePath: 'apps/web/public/assets/textures/generated/out.png',
      }),
    ).toThrow(/\.svg extension/i);

    const prevEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      expect(() =>
        generateProceduralTextureAsset({
          repoRoot,
          pattern: 'metal-brushed',
          size: 128,
          primaryHex: '#112233',
          secondaryHex: '#445566',
          outputRelativePath: 'apps/web/public/assets/textures/generated/prod.svg',
        }),
      ).toThrow(/disabled in production/i);
    } finally {
      process.env['NODE_ENV'] = prevEnv;
    }
  });

  it('reports ok=false cleanly when an allowlisted workspace script fails in a temp repo', async () => {
    const repoRoot = createTempRepo();
    fs.writeFileSync(path.join(repoRoot, 'package.json'), JSON.stringify({ name: 'tmp-fail' }));
    const result = await runAllowlistedWorkspaceCheck(repoRoot, 'lint:mcp');
    expect(result.script).toBe('lint:mcp');
    expect(result.ok).toBe(false);
    expect(result.output.length).toBeGreaterThan(0);
  });
});

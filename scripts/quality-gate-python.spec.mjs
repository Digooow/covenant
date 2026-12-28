import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  checkBareSideEffectImports,
  checkMarkdownParity,
  checkMergeConflictMarkers,
  checkPythonParity,
  checkTypeScriptParity,
  scanFileParity,
  scanRepositoryParity,
  walkSourceFiles,
} from './sonar-parity-rules.mjs';
import { isMarkdownTrackedFile, isParityTrackedFile } from './verify-commit-fast.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('Regressao Python P0-CI: captura complexidade, literais, parametros e antipadroes Sonar/Ruff', () => {
  const repeatedLiteral = [
    'def apply_colors(mat):',
    '    a = mat.inputs["Base Color"]',
    '    b = mat.inputs["Base Color"]',
    '    c = mat.inputs["Base Color"]',
    '    return (a, b, c)',
  ].join('\n');
  assert.ok(
    checkPythonParity('scripts/a.py', repeatedLiteral).some((f) => f.rule === 'python:S1192'),
    'Expected python:S1192 for repeated literal.',
  );

  const unusedParam = ['def split_body(obj, gender):', '    return obj.name'].join('\n');
  assert.ok(
    checkPythonParity('scripts/a.py', unusedParam).some((f) => f.rule === 'python:S1172'),
    'Expected python:S1172 for unused parameter.',
  );

  const fstringParam = ['def format_msg(mat, msg):', '    return f"{mat.name}: {msg}"'].join('\n');
  assert.deepEqual(checkPythonParity('scripts/a.py', fstringParam), []);

  const paramList = Array.from({ length: 14 }, (_, i) => `p${i}`).join(', ');
  const manyParams = `def fn(${paramList}):\n    return p0\n`;
  assert.ok(
    checkPythonParity('scripts/a.py', manyParams).some((f) => f.rule === 'python:S107'),
    'Expected python:S107 for > 13 parameters.',
  );

  const floatEq = 'def scale_check(k):\n    if k != 1.0:\n        return k\n    return 1\n';
  assert.ok(
    checkPythonParity('scripts/a.py', floatEq).some((f) => f.rule === 'python:S1244'),
    'Expected python:S1244 for float equality check.',
  );

  const dictCtor = 'CFG = dict(a=1, b=2)\n';
  assert.ok(
    checkPythonParity('scripts/a.py', dictCtor).some((f) => f.rule === 'python:S7498'),
    'Expected python:S7498 for dict(...) constructor.',
  );

  const chainedStarts =
    'def is_rel(v):\n    return v.startswith("//") or v.startswith("\\\\\\\\")\n';
  assert.ok(
    checkPythonParity('scripts/a.py', chainedStarts).some((f) => f.rule === 'python:S8513'),
    'Expected python:S8513 for chained startswith.',
  );

  const nestedTernary = 'def cols(n):\n    return n if n <= 3 else 2 if n == 4 else 3\n';
  assert.ok(
    checkPythonParity('scripts/a.py', nestedTernary).some((f) => f.rule === 'python:S3358'),
    'Expected python:S3358 for nested ternary.',
  );

  const collapsibleIf = [
    'def check(m, bones):',
    '    if m:',
    '        if m not in bones:',
    '            return False',
    '    return True',
  ].join('\n');
  assert.ok(
    checkPythonParity('scripts/a.py', collapsibleIf).some((f) => f.rule === 'python:S1066'),
    'Expected python:S1066 for collapsible nested if.',
  );

  const localCamel = 'def calc():\n    M_parent = 1\n    return M_parent\n';
  assert.ok(
    checkPythonParity('scripts/a.py', localCamel).some((f) => f.rule === 'python:S117'),
    'Expected python:S117 for local non-snake_case variable.',
  );

  const ruffAndRegex = [
    'import os  # noqa: E402',
    'import re',
    'def bad(x):',
    '    a = int(round(x))',
    '    try:',
    '        re.sub(r"[._]?(l|r)", "", str(a))',
    '        re.search(r"(\\d+)\\.(\\d+)", str(a))',
    '    except Exception:',
    '        return os.getpid()',
    '    return a',
  ].join('\n');
  const rules = new Set(checkPythonParity('scripts/a.py', ruffAndRegex).map((f) => f.rule));
  for (const expected of [
    'python:RUF100',
    'python:RUF046',
    'python:S6035',
    'python:S8786',
    'python:BLE001',
  ]) {
    assert.ok(rules.has(expected), `Expected ${expected} rule to trigger.`);
  }

  const deepComplex = [
    'def overloaded(items, flag_a, flag_b):',
    '    total = 0',
    '    for x in items:',
    '        if flag_a:',
    '            for y in x:',
    '                if flag_b:',
    '                    if y > 0:',
    '                        total += y',
    '                    elif y < 0:',
    '                        total -= y',
    '    return total',
  ].join('\n');
  assert.ok(
    checkPythonParity('scripts/a.py', deepComplex).some((f) => f.rule === 'python:S3776'),
    'Expected python:S3776 when cognitive complexity exceeds 15.',
  );

  const steppedSlice = 'def uv(bm):\n    for f in list(bm.faces)[::2]:\n        pass\n';
  assert.deepEqual(checkPythonParity('scripts/a.py', steppedSlice), []);
});

test('Regressao Markdown, Conflitos Git e Bare Import Babylon (0 problemas no repo)', () => {
  const conflictDoc = '# Titulo\n\n<<<<<<< HEAD\nfoo\n=======\nbar\n>>>>>>> origin/main\n';
  const conflictRules = new Set(checkMarkdownParity('docs/a.md', conflictDoc).map((f) => f.rule));
  assert.ok(conflictRules.has('policy:merge-conflict-markers'));

  const badMd =
    '# Heading\nTexto colado sem linha em branco\n\n```\ncode\n```\n\nhttp://example.com\n';
  const mdRules = new Set(checkMarkdownParity('docs/a.md', badMd).map((f) => f.rule));
  for (const expected of ['markdownlint:MD022', 'markdownlint:MD040', 'markdownlint:MD034']) {
    assert.ok(mdRules.has(expected), `Expected ${expected} to trigger.`);
  }

  const badTs = "import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';\n";
  assert.ok(
    checkBareSideEffectImports('apps/web/src/a.ts', badTs).some(
      (f) => f.rule === 'build:ignored-bare-import',
    ),
  );
  assert.ok(
    scanFileParity('scripts/a.mjs', '<<<<<<< HEAD\nconst x = 1;\n>>>>>>> b\n').some(
      (f) => f.rule === 'policy:merge-conflict-markers',
    ),
  );

  assert.equal(isParityTrackedFile('.agents/skills/blender-core/scripts/run_in_blender.py'), true);
  assert.equal(isMarkdownTrackedFile('README.md'), true);
  assert.equal(isMarkdownTrackedFile('docs/privado/segredo.md'), false);
});

test('Varredura completa Python e Markdown do repositorio retorna 0 violacoes', () => {
  const pyRoots = ['scripts/blender', '.agents/skills', '.claude/skills', '.gemini/skills'];
  const pyFiles = pyRoots
    .flatMap((root) => walkSourceFiles(REPO_ROOT, path.join(REPO_ROOT, root)))
    .filter((file) => file.rel.endsWith('.py'));
  assert.ok(pyFiles.length > 0, 'Expected tracked Python files to exist.');
  for (const file of pyFiles) {
    const content = fs.readFileSync(file.fullPath, 'utf8');
    assert.deepEqual(
      checkPythonParity(file.rel, content),
      [],
      `Python parity violation in ${file.rel}`,
    );
    assert.deepEqual(
      checkMergeConflictMarkers(file.rel, content),
      [],
      `Conflict marker in ${file.rel}`,
    );
  }

  const { filesCount, findings } = scanRepositoryParity(REPO_ROOT);
  assert.ok(filesCount > 0, 'Expected parity scan to inspect repository files.');
  assert.deepEqual(findings, []);
});

test('Regressao Pylance: scripts bpy nao herdam o typeCheckingMode strict do editor', () => {
  const config = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'pyrightconfig.json'), 'utf8'));
  assert.equal(config.typeCheckingMode, 'off');
  assert.equal(config.reportUndefinedVariable, 'error');
  assert.equal(config.reportMissingImports, 'none');
});

test('Regressao TypeScript P0-CI: captura S1788 e S4138 sem falsos positivos', () => {
  const s1788 = checkTypeScriptParity(
    'apps/web/src/a.ts',
    'const fn = (center: number, allowApply = true, motion?: number) => (allowApply ? center : motion);',
  );
  assert.ok(s1788.some((f) => f.rule === 'typescript:S1788'));
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'const fn = (center: number, allowApply?: boolean, motion?: number) => ((allowApply ?? true) ? center : motion);',
    ).length,
    0,
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'const fn = (center: number, motion?: number, allowApply = true) => (allowApply ? center : motion);',
    ).length,
    0,
  );

  const s4138 = checkTypeScriptParity(
    'apps/web/src/a.ts',
    'function sum(items: number[]) { let total = 0; for (let i = 0; i < items.length; i += 1) { total += items[i]; } return total; }',
  );
  assert.ok(s4138.some((f) => f.rule === 'typescript:S4138'));
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'function write(items: number[]) { for (let i = 0; i < items.length; i += 1) { items[i] = i; } }',
    ).length,
    0,
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'function sum(items: number[]) { let total = 0; for (let i = 0; i < items.length; i += 1) { total += items[i] + i; } return total; }',
    ).length,
    0,
  );
});

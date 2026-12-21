import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ESLint } from 'eslint';
import {
  parseGitleaksAllowlist,
  scanRepositorySecrets,
  scanSecretsContent,
  findLongDockerfileRunLines,
  findRunnerBundledNpmError,
  validateApiDockerfileBuildContext,
  findUnknownDockerfileInstructions,
  findCodeqlUploadVisibilityCoupling,
  findUnpinnedActionRefs,
  findUnreapedNamedContainers,
  validateCiWorkflowCodeqlGate,
  validateCiWorkflowSonarGate,
  validateCodeqlSarifDirectory,
  validateDeployWorkflowAndEdgeConfig,
  validatePrismaSchema,
  validateWorkflowsRunnerHygiene,
} from './ci-parity-checks.mjs';
import { enrichRemoteSonarError } from './sonar-quality-gate.mjs';
import {
  findInfraHardeningViolations,
  findRealBffCookieContractViolations,
  validateAuditSecurityInvariants,
} from './audit-parity-checks.mjs';
import { validateAuditAstInvariants } from './invariants-audit-checks.mjs';
import {
  findCodeqlSensitiveAuthMethodNames,
  findInsecureCookieCalls,
  validateCodeqlSecurityInvariants,
  validateLoggerRedosSafety,
} from './security-parity-checks.mjs';
import { CI_STATIC_WAVES, getAllStagesForMode } from './run-verify-suite.mjs';
import { auditGameBoundaries } from './audit-game-boundaries.mjs';
import { detectSonarCpdClones, scanRepositorySonarCpd } from './sonar-cpd-parity.mjs';
import {
  checkDockerfileParity,
  checkHtmlParity,
  checkPythonParity,
  checkScssParity,
  checkSuppressionBypass,
  checkTypeScriptParity,
  formatParityFinding,
  scanRepositoryParity,
  SUPPRESSION_MARKERS,
} from './sonar-parity-rules.mjs';
import {
  hasPrismaChanges,
  isCpdTrackedFile,
  isParityTrackedFile,
  isPrettierTrackedFile,
  isScriptsLintFile,
} from './verify-commit-fast.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const API_DIR = path.join(REPO_ROOT, 'apps', 'api');
const WEB_DIR = path.join(REPO_ROOT, 'apps', 'web');
const API_E2E_VIRTUAL = path.join(API_DIR, 'test', 'oauth-cache-storage.e2e-spec.ts');
const ROOT_SCRIPT_VIRTUAL = path.join(REPO_ROOT, 'scripts', 'virtual-script-check.mjs');
const WEB_SRC_VIRTUAL = path.join(WEB_DIR, 'src', 'app', 'core', 'stores', 'auth.store.ts');
const WEB_SPEC_VIRTUAL = path.join(WEB_DIR, 'src', 'app', 'core', 'stores', 'auth-iam.spec.ts');

const eslintCache = new Map();
function getEslintForDir(cwd) {
  let instance = eslintCache.get(cwd);
  if (!instance) {
    instance = new ESLint({
      cwd,
      overrideConfigFile: path.join(cwd, 'eslint.config.mjs'),
    });
    eslintCache.set(cwd, instance);
  }
  return instance;
}

async function lintSnippetInDir(cwd, code, filePath) {
  const eslint = getEslintForDir(cwd);
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.filter((m) => m.severity === 2) ?? [];
}

function lintWebSnippet(code, filePath = WEB_SRC_VIRTUAL) {
  return lintSnippetInDir(WEB_DIR, code, filePath);
}

function assertHasRule(findings, ruleId) {
  assert.ok(
    findings.some((f) => f.rule === ruleId),
    `Expected rule ${ruleId}, got: ${JSON.stringify(findings)}`,
  );
}

test('Suite 1 — SonarCloud Parity Engine: TypeScript rules (S6582, S7747, S7763, S7758, S7765, S7766, S7727, S7776, S7770, S7649, S7781, S7780, suppression)', () => {
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'if (active && active.name === q) {}'),
    'typescript:S6582',
  );
  assert.equal(checkTypeScriptParity('apps/web/src/a.ts', 'if (active?.name === q) {}').length, 0);
  assert.equal(
    checkTypeScriptParity('apps/web/src/a.ts', 'if (active && active.x !== y) {}').length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'return this.samples[this.samples.length - 1];'),
    'typescript:S7755',
  );
  assert.equal(checkTypeScriptParity('apps/web/src/a.ts', 'return this.samples.at(-1);').length, 0);

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'for (const c of [...group.children]) {}'),
    'typescript:S7747',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'for (const c of Array.from(set)) {}'),
    'typescript:S7747',
  );
  assert.equal(
    checkTypeScriptParity('apps/web/src/a.ts', 'for (const item of new Set(list)) {}').length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'apps/web/e2e/fixture.spec.ts',
      "import { expect } from '@playwright/test';\nexport { expect };",
    ),
    'typescript:S7763',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/e2e/fixture.spec.ts',
      "export { expect } from '@playwright/test';",
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const code = token.charCodeAt(0);'),
    'typescript:S7758',
  );
  assert.equal(
    checkTypeScriptParity('apps/web/src/a.ts', 'const code = token.codePointAt(0);').length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'return idx >= 0 ? idx : 0;'),
    'typescript:S7766',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const w = e.dtMs > max ? e.dtMs : max;'),
    'typescript:S7766',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const m = a < b ? a : b;'),
    'typescript:S7766',
  );
  assert.equal(checkTypeScriptParity('apps/web/src/a.ts', 'return Math.max(idx, 0);').length, 0);

  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'if (sets.some((set) => set === null)) return null;',
    ),
    'typescript:S7765',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const ok = items.some((item) => target === item);'),
    'typescript:S7765',
  );
  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      "const ok = items.some((item: string | null) => { return item === 'ember-slash'; });",
    ),
    'typescript:S7765',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      [
        'if (sets.includes(null)) return null;',
        'const byProp = modes.some((entry) => entry.id === mode);',
        'const hasNonNull = sets.some((set) => set !== null);',
        'const either = items.some((item) => item === a || item === b);',
        'const sameCase = items.some((item) => item === item.toLowerCase());',
      ].join('\n'),
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const out = items.map(formatSkillLabel);'),
    'typescript:S7727',
  );

  assertHasRule(
    checkTypeScriptParity(
      'packages/shared/src/domain/book-rules.ts',
      "const EDITABLE_STATUSES: readonly BookStatus[] = ['DRAFT'];\nconst ok = EDITABLE_STATUSES.includes(status);",
    ),
    'typescript:S7776',
  );
  assert.equal(
    checkTypeScriptParity(
      'packages/shared/src/domain/book-rules.ts',
      "const EDITABLE_STATUSES: ReadonlySet<BookStatus> = new Set(['DRAFT']);\nconst ok = EDITABLE_STATUSES.has(status);",
    ).length,
    0,
  );
  assertHasRule(
    checkTypeScriptParity(
      'scripts/sample-check.mjs',
      "function check(segs) { const states = segs.map((s) => s.raw); return !states.includes('blocked') && states.includes('raw'); }",
    ),
    'typescript:S7776',
  );
  assert.equal(
    checkTypeScriptParity(
      'scripts/sample-check.mjs',
      "function check(segs) { const states = new Set(segs.map((s) => s.raw)); return !states.has('blocked') && states.has('raw'); }",
    ).length,
    0,
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'const out = items.map((item) => formatSkillLabel(item)).filter(Boolean);',
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'packages/shared/src/domain/character-bazaar.ts',
      "const nums = csv.split(',').map((val) => Number(val));",
    ),
    'typescript:S7770',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const strs = ids.map(id => String(id));'),
    'typescript:S7770',
  );
  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'const flags = values.map((v: unknown) => { return Boolean(v); });',
    ),
    'typescript:S7770',
  );
  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      'const bigs = values.map(function (v) { return BigInt(v); });',
    ),
    'typescript:S7770',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'const truthy = items.filter((item) => item);'),
    'typescript:S7770',
  );
  assert.equal(
    checkTypeScriptParity(
      'packages/shared/src/domain/character-bazaar.ts',
      [
        "const nums = csv.split(',').map(Number);",
        'const strs = ids.map(String).filter(Boolean);',
        "const padded = ids.map((id) => String(id).padStart(2, '0'));",
        'const plusOne = ids.map((id) => Number(id) + 1);',
        'const narrowed = items.filter((item): item is string => Boolean(item));',
        'const asyncWrap = async (val: string) => Number(val);',
        'const nested = list.some((item) => Boolean(item.eggGroups?.length));',
      ].join('\n'),
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.directive.ts',
      "readonly order = input(0, { alias: 'pvOrder' });",
    ),
    'typescript:S7649',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.directive.ts', "@Input('pvOrder') order = 0;"),
    'typescript:S7649',
  );
  assert.equal(
    checkTypeScriptParity('apps/web/src/a.directive.ts', 'readonly pvOrder = input(0);').length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/api/src/a.ts', "const slug = raw.replace(/ /g, '-');"),
    'typescript:S7781',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/api/src/a.ts',
      "const slug = raw.replaceAll(' ', '-').replace(/\\s+/g, '-');",
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      "const bin = 'C:\\\\Program Files\\\\Chrome\\\\chrome.exe';",
    ),
    'typescript:S7780',
  );
  assertHasRule(
    checkTypeScriptParity('apps/api/src/a.ts', "const nl = '\\\\n';"),
    'typescript:S7780',
  );
  assertHasRule(
    checkTypeScriptParity(
      'scripts/security-parity-checks.mjs',
      'const msg = `${relPath}: backtracking multiline wildcard [\\\\s\\\\S]*? is forbidden.`;',
    ),
    'typescript:S7780',
  );
  assertHasRule(
    checkTypeScriptParity('scripts/security-parity-checks.mjs', 'const pat = `[\\\\s\\\\S]*?`;'),
    'typescript:S7780',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      [
        'const bin = String.raw`C:\\Program Files\\Chrome\\chrome.exe`;',
        'const msg = String.raw`${relPath}: wildcard [\\s\\S]*? forbidden.`;',
        "const norm = p.replaceAll('\\\\', '/').replaceAll(String.raw`\\n`, '\\n');",
        'const endBs = `${relPath}\\\\`;',
        'const headBs = `foo\\\\${relPath}[\\\\s\\\\S]`;',
        "const mixedEsc = 'line1\\n\\\\s+';",
        "type Key = 'a\\\\b';",
        "const obj = { 'a\\\\b': 1 };",
      ].join('\n'),
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'window.localStorage.setItem("k", "v");'),
    'typescript:S7764',
  );
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', 'if (typeof navigator !== "undefined") {}'),
    'typescript:S7764',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/web/src/a.ts',
      "@HostListener('window:keydown', ['$event'])\nconst val = globalThis.localStorage.getItem('k');\nconst locks = globalThis.navigator?.locks;",
    ).length,
    0,
  );

  assertHasRule(
    checkSuppressionBypass('apps/web/src/a.ts', `const x = 1; // ${SUPPRESSION_MARKERS.sonar}`),
    'policy:no-suppression',
  );
  assertHasRule(
    checkSuppressionBypass('apps/web/src/a.ts', `/* ${SUPPRESSION_MARKERS.cpd} */`),
    'policy:no-suppression',
  );
  assertHasRule(
    checkSuppressionBypass('apps/web/src/A.java', `@${SUPPRESSION_MARKERS.javaAnnotation}("all")`),
    'policy:no-suppression',
  );
  assert.equal(checkSuppressionBypass('apps/web/src/a.ts', 'const clean = true;').length, 0);
  for (const selfFile of ['scripts/sonar-parity-rules.mjs', 'scripts/quality-gate.spec.mjs']) {
    const selfContent = fs.readFileSync(path.join(REPO_ROOT, selfFile), 'utf8');
    assert.equal(checkSuppressionBypass(selfFile, selfContent).length, 0, selfFile);
  }

  assertHasRule(
    checkTypeScriptParity(
      'apps/api/src/a.ts',
      "import type { AIMessage } from '@langchain/core/messages';\nimport type { BaseMessage } from '@langchain/core/messages';",
    ),
    'typescript:S3863',
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/api/src/a.ts',
      "import type { AIMessage, BaseMessage } from '@langchain/core/messages';",
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'scripts/a.mjs',
      'export function scan(opts = { paths: [] }) { return opts.paths.length; }',
    ),
    'javascript:S7737',
  );
  assert.equal(
    checkTypeScriptParity(
      'scripts/a.mjs',
      'const DEFAULT_OPTS = { paths: [] };\nexport function scan(opts = DEFAULT_OPTS) { return opts.paths.length; }',
    ).length,
    0,
  );

  assertHasRule(
    checkTypeScriptParity(
      'scripts/a.mjs',
      'export function collect(a, b) {\n  const out = [];\n  out.push(a);\n  out.push(b);\n  return out;\n}',
    ),
    'javascript:S7778',
  );
  assert.equal(
    checkTypeScriptParity('scripts/a.mjs', 'export function collect(a, b) {\n  return [a, b];\n}')
      .length,
    0,
  );
  const pushMember = (a, b) => `export function f(g) {\n  g.${a}.push(1);\n  this.${b}.push(2);\n}`;
  assertHasRule(
    checkTypeScriptParity('apps/web/src/a.ts', pushMember('p', 'p').replace('g.p', 'this.p')),
    'javascript:S7778',
  );
  assert.equal(checkTypeScriptParity('apps/web/src/a.ts', pushMember('p', 'n')).length, 0);

  assertHasRule(
    checkTypeScriptParity(
      'scripts/a.mjs',
      'async function main() {}\nmain().catch(console.error);',
    ),
    'javascript:S7785',
  );
  assert.equal(
    checkTypeScriptParity('scripts/a.mjs', 'async function main() {}\nawait main();').length,
    0,
  );

  assertHasRule(
    checkPythonParity('scripts/blender/a.py', 'class COVENANT_OT_bad(object):\n    pass\n'),
    'python:S101',
  );
  assertHasRule(
    checkPythonParity('scripts/blender/a.py', 'for c in list(obj.users_collection):\n    pass\n'),
    'python:S7504',
  );
  const addonPy = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'blender', 'atlas_studio_addon.py'),
    'utf8',
  );
  assert.deepEqual(checkPythonParity('scripts/blender/atlas_studio_addon.py', addonPy), []);
});

test('Suite 1 — SonarCloud Parity Engine: HTML rules (Web:S6819, S1082, S6825, S6843, S6853, S7927)', () => {
  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<div role="region" aria-label="Calc"></div>'),
    'Web:S6819',
  );
  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<span role="meter" aria-valuenow="3"></span>'),
    'Web:S6819',
  );
  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<div role="progressbar" aria-valuenow="3"></div>'),
    'Web:S6819',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<section aria-label="Calc"></section><div [attr.role]="open ? \'dialog\' : null"></div>',
    ).length,
    0,
  );

  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<p class="chip" role="status">Online</p>'),
    'Web:S6819',
  );
  assert.equal(
    checkHtmlParity('apps/web/src/a.html', '<output class="chip">Online</output>').length,
    0,
  );

  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<div class="backdrop" (click)="close()"></div>'),
    'Web:S1082',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<button type="button" (click)="close()"></button><div (click)="focus()" (keydown)="onKey($event)"></div>',
    ).length,
    0,
  );

  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<canvas tabindex="0" aria-hidden="true"></canvas>'),
    'Web:S6825',
  );
  assert.equal(
    checkHtmlParity('apps/web/src/a.html', '<canvas aria-hidden="true"></canvas>').length,
    0,
  );

  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<button type="button" role="presentation">X</button>'),
    'Web:S6843',
  );
  assert.equal(
    checkHtmlParity('apps/web/src/a.html', '<button type="button">X</button>').length,
    0,
  );

  assertHasRule(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<a routerLink="/mundo" [attr.aria-pressed]="active">Mundo</a>',
    ),
    'Web:S6842',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<a routerLink="/mundo" [attr.aria-current]="active ? \'page\' : null">Mundo</a>',
    ).length,
    0,
  );

  assertHasRule(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<label><span>Busca</span><input type="text" /><button type="submit">Ir</button></label>',
    ),
    'Web:S6853',
  );
  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<label>Sem for nem input</label>'),
    'Web:S6853',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<label for="q">Busca</label><input id="q" /><label [for]="\'id-\' + side">Lado</label>',
    ).length,
    0,
  );

  assertHasRule(
    checkHtmlParity('apps/web/src/a.html', '<select id="x" aria-label="Perfil"></select>'),
    'Web:S7927',
  );
  assertHasRule(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<button type="button" aria-label="Abrir">Detalhes</button>',
    ),
    'Web:S7927',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<label for="x" class="sr-only-static">Perfil</label><select id="x"></select><button type="button" aria-label="Detalhes da Habilidade">Detalhes</button>',
    ).length,
    0,
  );

  assertHasRule(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<h1 id="main-heading"><img src="assets/brand/covenant-wordmark.png" alt="Covenant" /></h1>',
    ),
    'Web:S6850',
  );
  assert.equal(
    checkHtmlParity(
      'apps/web/src/a.html',
      '<h1 id="main-heading"><span class="sr-only-static">Covenant</span><img src="assets/brand/covenant-wordmark.png" alt="" aria-hidden="true" /></h1>',
    ).length,
    0,
  );
});

test('Suite 1 — SonarCloud Parity Engine: SCSS rules (css:S9440, css:S4656, css:S4666)', () => {
  assertHasRule(
    checkScssParity('apps/web/src/app/x.scss', '.modal { transition: opacity 0.2s; }'),
    'css:S9440',
  );
  assert.equal(
    checkScssParity(
      'apps/web/src/app/x.scss',
      '.modal { transition: opacity 0.2s; }\n@media (prefers-reduced-motion: reduce) { .modal { transition: none; } }',
    ).length,
    0,
  );

  assertHasRule(
    checkScssParity('apps/web/src/styles/a.scss', '.box { display: flex; gap: 4px; gap: 8px; }'),
    'css:S4656',
  );
  assert.equal(
    checkScssParity('apps/web/src/styles/a.scss', '.box { display: flex; gap: 8px; }').length,
    0,
  );

  assertHasRule(
    checkScssParity(
      'apps/web/src/styles/a.scss',
      '.btn-secundario { color: red; }\n.other { color: blue; }\n.btn-secundario { gap: 4px; }',
    ),
    'css:S4666',
  );
  assert.equal(
    checkScssParity(
      'apps/web/src/styles/a.scss',
      '.btn-secundario { color: red; }\n@media (max-width: 768px) { .btn-secundario { gap: 4px; } }\n:root { --game-type-#{$type}-bg: red; }',
    ).length,
    0,
  );
});

test('Suite 2 — Real ESLint + SonarJS AST catches all historical JS/TS SonarCloud & Prettier errors', async () => {
  const cases = [
    {
      name: 'typescript:S9382 (no-await-in-loop)',
      rule: 'no-await-in-loop',
      code: 'export async function runLoop(ids: string[]): Promise<void> {\n  for (const id of ids) {\n    await Promise.resolve(id);\n  }\n}\n',
    },
    {
      name: 'typescript:S3358 (nested ternary in source)',
      rule: 'sonarjs/no-nested-conditional',
      code: 'export function pick(a: boolean, b: boolean): number {\n  return a ? 1 : b ? 2 : 3;\n}\n',
    },
    {
      name: 'typescript:S3358 (nested ternary in spec)',
      rule: 'sonarjs/no-nested-conditional',
      filePath: WEB_SPEC_VIRTUAL,
      code: 'export function pickSpec(a: boolean, b: boolean): number {\n  return a ? 1 : b ? 2 : 3;\n}\n',
    },
    {
      name: 'typescript:S3776 (cognitive-complexity)',
      rule: 'sonarjs/cognitive-complexity',
      code: [
        'export function complex(a: number, b: number, c: number, d: number, e: number): number {',
        '  let total = 0;',
        '  if (a > 0) {',
        '    for (let i = 0; i < b; i += 1) {',
        '      if (i % 2 === 0) {',
        '        total += c > 0 ? (d > 0 ? e : 1) : 2;',
        '      } else if (d > 3) {',
        '        while (total < 10) {',
        '          total += e > 0 ? 2 : 1;',
        '        }',
        '      }',
        '    }',
        '  }',
        '  return total;',
        '}',
        '',
      ].join('\n'),
    },
    {
      name: 'typescript:S7503 (require-await)',
      rule: '@typescript-eslint/require-await',
      code: 'export async function noAwait(): Promise<number> {\n  return 42;\n}\n',
    },
    {
      name: 'typescript:S6582 (prefer-optional-chain)',
      rule: '@typescript-eslint/prefer-optional-chain',
      code: 'export function len(x?: { name: string }): number {\n  return x && x.name ? x.name.length : 0;\n}\n',
    },
    {
      name: 'typescript:S2933 (prefer-readonly)',
      rule: '@typescript-eslint/prefer-readonly',
      code: 'export class Holder {\n  private count = 1;\n  getCount(): number {\n    return this.count;\n  }\n}\n',
    },
    {
      name: 'typescript:S8786 (super-linear-regex)',
      rule: 'sonarjs/super-linear-regex',
      code: 'export const BAD_REGEX = /^\\s*(.*)\\s*$/;\n',
    },
    {
      name: 'typescript:S5869 (duplicates-in-character-class)',
      rule: 'sonarjs/duplicates-in-character-class',
      code: 'export const DUP_CHAR = /[a-za]/;\n',
    },
    {
      name: 'typescript:S4624 (no-nested-template-literals)',
      rule: 'sonarjs/no-nested-template-literals',
      code: 'export function tpl(a: string, b: string): string {\n  return `outer-${`inner-${a}`}-${b}`;\n}\n',
    },
    {
      name: 'typescript:S3516 (no-invariant-returns)',
      rule: 'sonarjs/no-invariant-returns',
      code: 'export function same(flag: boolean): number {\n  if (flag) {\n    return 1;\n  }\n  return 1;\n}\n',
    },
    {
      name: 'typescript:S5906 (prefer-specific-assertions)',
      rule: 'sonarjs/prefer-specific-assertions',
      filePath: WEB_SPEC_VIRTUAL,
      code: "it('checks undefined', () => {\n  const val: number | undefined = undefined;\n  expect(val).toBe(undefined);\n});\n",
    },
    {
      name: 'typescript:S107 (max-params)',
      rule: 'max-params',
      code: 'export function tooMany(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number): number {\n  return a + b + c + d + e + f + g + h;\n}\n',
    },
    {
      name: 'typescript:S7765 (prefer-includes)',
      rule: '@typescript-eslint/prefer-includes',
      code: 'export function hasTarget(items: readonly string[], target: string): boolean {\n  return items.indexOf(target) !== -1;\n}\n',
    },
    {
      name: 'typescript:S6606 (prefer-nullish-coalescing ??= — Run 46273595000)',
      rule: '@typescript-eslint/prefer-nullish-coalescing',
      code: [
        'export class LazySessionHolder {',
        '  private pending: Promise<number> | null = null;',
        '  ensure(): Promise<number> {',
        '    if (!this.pending) {',
        '      this.pending = Promise.resolve(1);',
        '    }',
        '    return this.pending;',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      name: 'typescript:S1528 (sonarjs/array-constructor)',
      rule: 'sonarjs/array-constructor',
      code: 'export const zeroes = new Array<number>(4).fill(0);\n',
    },
    {
      name: 'typescript:S6551 (no-base-to-string with unknown error)',
      rule: '@typescript-eslint/no-base-to-string',
      code: 'export function logErr(err: unknown): string {\n  return `Failed: ${String(err)}`;\n}\n',
    },
    {
      name: 'typescript:S6551 (no-base-to-string with plain object)',
      rule: '@typescript-eslint/no-base-to-string',
      code: 'export function logObj(payload: { code: string }): string {\n  return `Failed: ${payload}`;\n}\n',
    },
    {
      name: 'prettier/prettier formatting mismatch',
      rule: 'prettier/prettier',
      code: 'export const   uglyFormatting=1\n',
    },
    {
      name: 'typescript:S3863 (no-duplicate-imports)',
      rule: 'no-duplicate-imports',
      code: "import type { AIMessage } from '@langchain/core/messages';\nimport { HumanMessage } from '@langchain/core/messages';\nexport type Msg = AIMessage | typeof HumanMessage;\n",
    },
    {
      name: 'typescript:S9383 (no-floating-promises)',
      rule: '@typescript-eslint/no-floating-promises',
      code: 'export function boot(): void {\n  Promise.resolve(1);\n}\n',
    },
    {
      name: 'typescript:S1313 (no-hardcoded-ip in app source)',
      rule: 'sonarjs/no-hardcoded-ip',
      code: "export const PUBLIC_HOST_IP = '104.26.10.233';\n",
    },
    {
      name: 'typescript:S1313 (no-hardcoded-ip in api e2e)',
      rule: 'sonarjs/no-hardcoded-ip',
      cwd: API_DIR,
      filePath: API_E2E_VIRTUAL,
      code: "export const PUBLIC_E2E_IP = '104.26.10.233';\n",
    },
    {
      name: 'javascript:S4036 (no-os-command-from-path in scripts)',
      rule: 'sonarjs/no-os-command-from-path',
      cwd: REPO_ROOT,
      filePath: ROOT_SCRIPT_VIRTUAL,
      code: "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['status']);\n",
    },
    {
      name: 'javascript:S6035 (single-character-alternation in scripts)',
      rule: 'sonarjs/single-character-alternation',
      cwd: REPO_ROOT,
      filePath: ROOT_SCRIPT_VIRTUAL,
      code: 'export const SINGLE_ALT = /(?:a|b)/;\n',
    },
    {
      name: 'javascript:S6353 (concise-regex in scripts)',
      rule: 'sonarjs/concise-regex',
      cwd: REPO_ROOT,
      filePath: ROOT_SCRIPT_VIRTUAL,
      code: 'export const VERBOSE_WORD = /[A-Za-z0-9_]+/;\n',
    },
    {
      name: 'javascript:S2310 (updated-loop-counter in scripts)',
      rule: 'sonarjs/updated-loop-counter',
      cwd: REPO_ROOT,
      filePath: ROOT_SCRIPT_VIRTUAL,
      code: 'export function badLoop() {\n  let sum = 0;\n  for (let i = 0; i < 4; i += 1) {\n    i = 2;\n    sum += i;\n  }\n  return sum;\n}\n',
    },
    {
      name: 'typescript:S1874 (sonarjs/deprecation)',
      rule: 'sonarjs/deprecation',
      code: '/** @deprecated use nextFn */\nfunction oldFn(): number {\n  return 1;\n}\nexport const val = oldFn();\n',
    },
    {
      name: 'javascript:S9382 (no-await-in-loop in scripts)',
      rule: 'no-await-in-loop',
      cwd: REPO_ROOT,
      filePath: ROOT_SCRIPT_VIRTUAL,
      code: 'export async function seq(xs) {\n  for (const x of xs) {\n    await Promise.resolve(x);\n  }\n}\n',
    },
  ];

  for (const testCase of cases) {
    const messages = await lintSnippetInDir(
      testCase.cwd ?? WEB_DIR,
      testCase.code,
      testCase.filePath ?? WEB_SRC_VIRTUAL,
    );
    assert.ok(
      messages.some((m) => m.ruleId === testCase.rule),
      `Expected ESLint rule ${testCase.rule} for "${testCase.name}", got: ${JSON.stringify(messages)}`,
    );
  }

  const safeDocIpMessages = await lintSnippetInDir(
    API_DIR,
    "export const DOC_E2E_IP = '203.0.113.10';\n",
    API_E2E_VIRTUAL,
  );
  assert.equal(
    safeDocIpMessages.filter((m) => m.ruleId === 'sonarjs/no-hardcoded-ip').length,
    0,
    'RFC 5737 documentation IP 203.0.113.10 must be allowed in E2E suites.',
  );

  const cleanS6551Messages = await lintWebSnippet(
    "import { formatUnknownError } from '@covenant/shared';\nexport function safeLog(err: unknown): string {\n  return `Failed: ${formatUnknownError(err)}`;\n}\n",
  );
  assert.equal(
    cleanS6551Messages.filter((m) => m.ruleId === '@typescript-eslint/no-base-to-string').length,
    0,
    'formatUnknownError(err) must satisfy typescript:S6551 without [object Object] warnings.',
  );
});

test('Suite 3 — Historical CI Pipeline Failure Invariants', () => {
  const ciYml = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.doesNotMatch(
    ciYml,
    /KAFKA_ADVERTISED_LISTENERS:[^\n]*0\.0\.0\.0/,
    'Run 45106052067 regression: KAFKA_ADVERTISED_LISTENERS must never use 0.0.0.0.',
  );

  for (const requiredStep of [
    'gitleaks',
    'npm audit --omit=dev --audit-level=high',
    'node scripts/run-verify-suite.mjs --mode=ci-static',
    'npm run test',
    'npm run build',
    'npm run audit:ui',
    'npm run test:e2e:web',
    'trivy-action',
    'sonarqube:',
    'needs: [verify]',
  ]) {
    assert.ok(ciYml.includes(requiredStep), `Missing CI gate invariant: ${requiredStep}`);
  }

  assert.ok(
    CI_STATIC_WAVES.flat().includes('typecheck:api') && CI_STATIC_WAVES.flat().includes('lint:web'),
  );

  assert.deepEqual(validateCiWorkflowCodeqlGate(REPO_ROOT), []);
  assert.equal(
    findCodeqlUploadVisibilityCoupling(
      "          upload: ${{ (github.event.repository.private == false || vars.ENABLE_CODEQL_UPLOAD == 'true') && 'always' || 'never' }}",
      'ci.yml',
    ).length,
    1,
  );
  assert.deepEqual(
    findCodeqlUploadVisibilityCoupling(
      "          upload: ${{ vars.ENABLE_CODEQL_UPLOAD == 'true' && 'always' || 'never' }}",
      'ci.yml',
    ),
    [],
  );
  assert.deepEqual(validateCiWorkflowSonarGate(REPO_ROOT), []);
  assert.deepEqual(validateWorkflowsRunnerHygiene(REPO_ROOT), []);
  assert.equal(findUnreapedNamedContainers('docker run -d --name s3 img', 'ci.yml').length, 1);
  assert.equal(findUnpinnedActionRefs('      - uses: actions/checkout@v4', 'ci.yml').length, 1);
  assert.deepEqual(
    findUnpinnedActionRefs(
      [
        `        uses: actions/checkout@${'a'.repeat(40)} # v4`,
        '        uses: ./.github/actions/local',
      ].join('\n'),
      'ci.yml',
    ),
    [],
  );

  const missingTokenErr = enrichRemoteSonarError(
    new Error("HTTP 404 from https://sonarcloud.io/api/hotspots/search: Project doesn't exist"),
    'https://sonarcloud.io',
    'Digooow_covenant',
    '',
  );
  assert.match(missingTokenErr.message, /SONAR_TOKEN/);
  assert.match(missingTokenErr.message, /50k private LOC/);

  const withTokenErr = enrichRemoteSonarError(
    new Error("HTTP 404 from https://sonarcloud.io/api/hotspots/search: Project doesn't exist"),
    'https://sonarcloud.io',
    'Digooow_covenant',
    'token-present',
  );
  assert.match(withTokenErr.message, /Browse permission/);

  const sarifTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-sarif-gate-'));
  try {
    fs.writeFileSync(
      path.join(sarifTmpDir, 'clean.sarif'),
      JSON.stringify({
        runs: [
          {
            results: [
              {
                ruleId: 'js/note-only',
                level: 'note',
                message: { text: 'Info only' },
              },
              {
                ruleId: 'js/suppressed',
                level: 'error',
                suppressions: [{ kind: 'inSource' }],
                message: { text: 'Suppressed' },
              },
            ],
          },
        ],
      }),
    );
    assert.deepEqual(validateCodeqlSarifDirectory(sarifTmpDir), []);

    fs.writeFileSync(
      path.join(sarifTmpDir, 'finding.sarif'),
      JSON.stringify({
        runs: [
          {
            results: [
              {
                ruleId: 'js/sql-injection',
                level: 'error',
                message: { text: 'Unsafe SQL query' },
                locations: [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: 'apps/api/src/example.ts' },
                      region: { startLine: 42 },
                    },
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    const findings = validateCodeqlSarifDirectory(sarifTmpDir);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /js\/sql-injection.*apps\/api\/src\/example\.ts:42/);
  } finally {
    fs.rmSync(sarifTmpDir, { recursive: true, force: true });
  }

  const uiGate = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'ui-quality-gate.mjs'), 'utf8');
  for (const symbol of [
    'tryCreatePageTarget',
    'probePageTarget',
    'waitForPageTarget',
    "'.wasm': 'application/wasm'",
    'readProductionCspHeader',
    "'Content-Security-Policy'",
    'isStudioFullscreenRoute',
    'hasBackdropBlur',
    'hasScenicTextShadow',
  ]) {
    assert.ok(uiGate.includes(symbol), `ui-quality-gate.mjs missing safeguard: ${symbol}`);
  }

  const headersFile = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'web', 'public', '_headers'),
    'utf8',
  );
  const cspLine = headersFile
    .split(/\r?\n/)
    .find((line) => line.trim().startsWith('Content-Security-Policy:'));
  assert.ok(cspLine, 'apps/web/public/_headers must define Content-Security-Policy.');
  const headerLines = new Set(headersFile.split(/\r?\n/).map((line) => line.trim()));
  assert.ok(
    headerLines.has('Cross-Origin-Opener-Policy: same-origin'),
    'MEL-28: COOP same-origin isola a aba; o login Google é redirect, não popup.',
  );
  assert.ok(
    headerLines.has('Cross-Origin-Embedder-Policy: credentialless'),
    'MEL-28: COEP credentialless libera SharedArrayBuffer sem exigir CORP dos assets externos.',
  );
  assert.match(cspLine, /script-src[^;]*'wasm-unsafe-eval'/);
  assert.match(
    cspLine,
    /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/,
    'MEL-08-INFRA: Cloudflare Web Analytics beacon needs static.cloudflareinsights.com in script-src.',
  );
  assert.match(
    cspLine,
    /connect-src[^;]*https:\/\/cloudflareinsights\.com/,
    'MEL-08-INFRA: Cloudflare Web Analytics reports to cloudflareinsights.com via connect-src.',
  );
  assert.doesNotMatch(cspLine, /script-src[^;]*'unsafe-(inline|eval)'/);
  assert.match(cspLine, /worker-src[^;]*\bblob:/);
  assert.match(cspLine, /img-src[^;]*\bblob:/);
  assert.match(
    cspLine,
    /connect-src[^;]*\bblob:/,
    'connect-src must allow blob: so Babylon.js GLTF loader can decode embedded GLB WebP textures.',
  );
  const legacyOriginsRe = new RegExp(
    ['poke', 'api\\.co|raw\\.githubusercontent\\.com'].join(''),
    'i',
  );
  assert.doesNotMatch(cspLine, legacyOriginsRe);

  const jestE2e = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'apps', 'api', 'test', 'jest-e2e.json'), 'utf8'),
  );
  assert.ok(
    Array.isArray(jestE2e.setupFiles) && jestE2e.setupFiles.includes('./setup-e2e-env.ts'),
    'Run 45373283111 regression: jest-e2e.json must register ./setup-e2e-env.ts in setupFiles.',
  );
  const setupE2eEnv = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'api', 'test', 'setup-e2e-env.ts'),
    'utf8',
  );
  assert.match(setupE2eEnv, /GOOGLE_CLIENT_ID/);
  assert.match(setupE2eEnv, /GOOGLE_CLIENT_SECRET/);

  const boundariesReport = auditGameBoundaries();
  assert.ok(boundariesReport.filesScanned > 0, 'audit:boundaries must scan Covenant source files.');
  assert.deepEqual(boundariesReport.violations, []);

  const sonarProps = fs.readFileSync(path.join(REPO_ROOT, '.sonarcloud.properties'), 'utf8');
  assert.match(sonarProps, /apps\/api\/prisma\/migrations\/\*\*/);
  assert.match(sonarProps, /apps\/web\/public\/assets\/draco\/\*\*/);
  assert.match(sonarProps, /apps\/web\/public\/assets\/havok\/\*\*/);
  assert.match(sonarProps, /sonar\.test\.inclusions=.*apps\/api\/test\/\*\*\/\*\.ts/);
  assert.match(sonarProps, /sonar\.test\.inclusions=.*apps\/web\/e2e\/\*\*\/\*\.ts/);
  assert.match(sonarProps, /sonar\.test\.inclusions=.*spec-helper\.ts/);
  assert.match(sonarProps, /sonar\.cpd\.exclusions=.*\*\*\/\*\.spec\.ts/);
  assert.match(sonarProps, /sonar\.cpd\.exclusions=.*\*\*\/\*\.e2e-spec\.ts/);

  const mcpCfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.vscode', 'mcp.json'), 'utf8'));
  assert.ok(mcpCfg.servers?.['covenant-devkit'], '.vscode/mcp.json must register covenant-devkit.');
  assert.ok(mcpCfg.servers?.blender, '.vscode/mcp.json must register blender.');

  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'GEMINI.md')), 'GEMINI.md must exist at repo root.');
  const requiredBlenderSkills = [
    'blender-core',
    'blender-stylized-npr',
    'blender-character-rigging',
    'blender-animation',
    'blender-game-optimization',
    'blender-export-pipelines',
    'blender-asset-qa',
  ];
  for (const agentRoot of ['.agents', '.claude', '.gemini']) {
    for (const skill of requiredBlenderSkills) {
      const skillFile = path.join(REPO_ROOT, agentRoot, 'skills', skill, 'SKILL.md');
      assert.ok(fs.existsSync(skillFile), `Missing Blender skill parity file: ${skillFile}`);
    }
  }
});

test('Suite 4 — Live Codebase SonarCloud Parity Smoke Check', () => {
  const { filesCount, findings } = scanRepositoryParity(REPO_ROOT);
  assert.ok(filesCount > 0, 'Expected source files to be scanned.');
  assert.equal(
    findings.length,
    0,
    `Expected 0 parity violations in codebase, found:\n${findings.map((f) => formatParityFinding(f)).join('\n')}`,
  );
});

test('Suite 5 — Local Secret Scanning Parity (Gitleaks gate)', () => {
  const allowlist = parseGitleaksAllowlist(REPO_ROOT);
  const syntheticGithubPat = ['ghp_', 'a'.repeat(36)].join('');
  const syntheticAwsKey = ['AKIA', '1234567890ABCDEF'].join('');
  const syntheticPemHeader = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');
  const syntheticResendKey = ['re_', '1234567890abcdefghijklmnop'].join('');
  const syntheticSonarToken = ['sqp_', 'a'.repeat(40)].join('');
  const syntheticPostgresUri = ['postgres', '://user:', 'supersecret', '@db:5432/prod'].join('');
  const benignLoopbackUri = ['postgresql', '://mock:', 'mock', '@127.0.0.1:5432/mock'].join('');
  const websocketSampleNonce = ['dGhlIHNhbXBsZSBub25j', 'ZQ=='].join('');
  const genericSecretLine = `headers: { 'sec-websocket-key': '${websocketSampleNonce}' }`;

  assert.equal(
    scanSecretsContent('apps/web/a.spec.ts', genericSecretLine)[0]?.rule,
    'generic-api-key',
  );
  assert.deepEqual(scanSecretsContent('apps/web/a.spec.ts', genericSecretLine, allowlist), []);
  assert.deepEqual(
    scanSecretsContent(
      'apps/api/a.spec.ts',
      "const fixture = { password: 'PlainPassword123', key: 'saves/account-1/slot-0.sav' };",
    ),
    [],
  );

  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const db = '${syntheticPostgresUri}';`, allowlist)[0]
      ?.rule,
    'postgres-uri-secret',
  );
  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const db = '${benignLoopbackUri}';`, allowlist).length,
    0,
  );

  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const t = '${syntheticGithubPat}';`, allowlist)[0]
      ?.rule,
    'github-pat',
  );
  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const k = '${syntheticAwsKey}';`, allowlist)[0]?.rule,
    'aws-access-key',
  );
  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const p = '${syntheticPemHeader}';`, allowlist)[0]
      ?.rule,
    'private-key',
  );
  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const r = '${syntheticResendKey}';`, allowlist)[0]
      ?.rule,
    'resend-api-key',
  );
  assert.equal(
    scanSecretsContent('apps/api/src/a.ts', `const s = '${syntheticSonarToken}';`, allowlist)[0]
      ?.rule,
    'sonar-token',
  );
  assert.equal(
    scanSecretsContent(
      'apps/api/src/a.ts',
      `const t = '${syntheticGithubPat}'; // gitleaks:allow`,
      allowlist,
    ).length,
    0,
  );
  assert.equal(
    scanSecretsContent('.env.example', `RESEND_API_KEY=${syntheticResendKey}`, allowlist).length,
    0,
  );

  const { filesCount, findings } = scanRepositorySecrets(REPO_ROOT);
  assert.ok(filesCount > 0, 'Expected repository files to be scanned for secrets.');
  assert.equal(
    findings.length,
    0,
    `Expected 0 secret findings in repository, found: ${JSON.stringify(findings)}`,
  );
});

test('Suite 6b — api.Dockerfile has no orphan continuation lines (merge of PR #4, a75a14c)', () => {
  const realDockerfile = fs.readFileSync(
    path.join(REPO_ROOT, 'infra', 'docker', 'api.Dockerfile'),
    'utf8',
  );
  assert.deepEqual(findUnknownDockerfileInstructions(realDockerfile), []);

  const brokenDockerfile = [
    'FROM node:22-slim AS runner',
    'RUN rm -rf /usr/local/lib/node_modules/npm \\',
    '  && rm -f /usr/local/bin/npm',
    '    /usr/local/bin/npx',
  ].join('\n');
  const errors = findUnknownDockerfileInstructions(brokenDockerfile);
  assert.ok(
    errors.some((msg) => msg.includes('/usr/local/bin/npx')),
    `Expected orphan continuation line to be rejected, got: ${JSON.stringify(errors)}`,
  );

  const longRunDockerfile = `FROM node:22-slim\nRUN npm ci --omit=dev ${'--flag '.repeat(24)}`;
  assert.equal(findLongDockerfileRunLines(longRunDockerfile).length, 1);
  assertHasRule(
    checkDockerfileParity('infra/docker/api.Dockerfile', longRunDockerfile),
    'docker:S7020',
  );
  assert.deepEqual(findLongDockerfileRunLines(realDockerfile), []);
});

test('Suite 6 — Docker Build Context & Root Lifecycle Simulation (Runs 45942849996 & 45942850091)', () => {
  const realPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const brokenPkg = {
    ...realPkg,
    scripts: {
      ...realPkg.scripts,
      prepare: 'node scripts/setup-git-hooks.mjs',
    },
  };

  const brokenErrors = validateApiDockerfileBuildContext(REPO_ROOT, {
    packageJsonOverride: brokenPkg,
  });
  assert.ok(
    brokenErrors.some(
      (msg) => (msg.includes('builder') || msg.includes('prod-deps')) && msg.includes('prepare'),
    ),
    `Expected Docker lifecycle simulation to catch missing scripts/ in prepare hook, got: ${JSON.stringify(brokenErrors)}`,
  );

  assert.match(findRunnerBundledNpmError([{ command: 'apt-get update' }]) ?? '', /bundled npm/);
  assert.equal(
    findRunnerBundledNpmError([
      {
        command: 'apt-get update && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm',
      },
    ]),
    null,
  );

  const realErrors = validateApiDockerfileBuildContext(REPO_ROOT);
  assert.equal(
    realErrors.length,
    0,
    `Expected api.Dockerfile build context & lifecycle simulation to pass, got:\n${realErrors.join('\n')}`,
  );

  const localPrepare = spawnSync(realPkg.scripts.prepare, {
    cwd: REPO_ROOT,
    shell: true,
    encoding: 'utf8',
  });
  assert.equal(
    localPrepare.status,
    0,
    `Expected root prepare script to succeed in repo root, stderr: ${localPrepare.stderr}`,
  );
});

test('Suite 7 — Deploy Workflow, Edge Config, Prisma & Full-Stage Hook Parity', () => {
  const deployErrors = validateDeployWorkflowAndEdgeConfig(REPO_ROOT);
  assert.equal(
    deployErrors.length,
    0,
    `Expected deploy/edge checks to pass, got:\n${deployErrors.join('\n')}`,
  );

  const prismaErrors = validatePrismaSchema(REPO_ROOT);
  assert.equal(
    prismaErrors.length,
    0,
    `Expected Prisma schema & migrations to pass, got:\n${prismaErrors.join('\n')}`,
  );

  assert.equal(isPrettierTrackedFile('apps/web/src/app/app.ts'), true);
  assert.equal(isPrettierTrackedFile('apps/web/functions/api/[[path]].ts'), true);
  assert.equal(isPrettierTrackedFile('apps/web/playwright.config.ts'), true);
  // Regressão CI: lint:scripts (Prettier via ESLint) falhou em scripts/*.mjs que o hook de commit não checava.
  assert.equal(isScriptsLintFile('scripts/quality-gate.spec.mjs'), true);
  assert.equal(isScriptsLintFile(String.raw`scripts\verify-commit-fast.mjs`), true);
  assert.equal(isScriptsLintFile('apps/api/src/main.ts'), false);
  assert.equal(isPrettierTrackedFile('README.md'), false);
  assert.equal(isParityTrackedFile('apps/web/src/app/app.html'), true);
  assert.equal(
    isParityTrackedFile(
      'apps/api/prisma/migrations/20261201000000_init_covenant_schema/migration.sql',
    ),
    false,
  );
  assert.equal(isParityTrackedFile('apps/web/public/assets/draco/draco_decoder.js'), false);
  assert.equal(isParityTrackedFile('scripts/sonar-parity-rules.mjs'), true);
  assert.equal(isParityTrackedFile('scripts/blender/atlas_studio_addon.py'), true);
  assert.equal(isParityTrackedFile('infra/docker/api.Dockerfile'), true);
  assert.equal(isParityTrackedFile('README.md'), false);
  assert.equal(hasPrismaChanges(['apps/api/prisma/schema.prisma']), true);
  assert.equal(hasPrismaChanges(['apps/web/src/main.ts']), false);

  const expectedLocalTestStages = [
    'audit:secrets',
    'audit:boundaries',
    'audit:sonar:loc',
    'audit:prisma',
    'format:check',
    'build:shared',
    'build:mcp',
    'typecheck:shared',
    'typecheck:api',
    'typecheck:web',
    'typecheck:mcp',
    'lint:shared',
    'lint:api',
    'lint:web',
    'lint:mcp',
    'lint:scripts',
    'audit:duplication',
    'test:quality-gates',
    'test:unit:shared',
    'test:unit:api',
    'test:unit:web',
    'test:unit:mcp',
  ];
  const localTestStages = getAllStagesForMode('test', false);
  for (const stage of expectedLocalTestStages) {
    assert.ok(localTestStages.includes(stage), `Local npm test missing CI-parity stage: ${stage}`);
  }

  const ciTestStages = getAllStagesForMode('test', true);
  for (const stage of [
    'test:quality-gates',
    'test:unit:shared',
    'test:unit:api',
    'test:unit:web',
    'test:unit:mcp',
  ]) {
    assert.ok(ciTestStages.includes(stage), `CI npm test missing stage: ${stage}`);
  }
  assert.equal(
    ciTestStages.some((stage) => stage.startsWith('lint:') || stage.startsWith('typecheck:')),
    false,
    'CI npm test must not duplicate lint:* or typecheck:* already run in ci.yml.',
  );

  const pushStages = getAllStagesForMode('push', false);
  for (const requiredStage of [
    ...expectedLocalTestStages,
    'audit:deps',
    'test:e2e:api',
    'build:api',
    'build:mcp',
    'build:web',
    'audit:ui',
    'test:e2e:web',
    'audit:docker',
  ]) {
    assert.ok(
      pushStages.includes(requiredStage),
      `verify:push missing CI-parity stage: ${requiredStage}`,
    );
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts?.['verify:commit'], 'node scripts/verify-commit-fast.mjs');
  assert.equal(pkg.scripts?.['verify:push'], 'node scripts/run-verify-suite.mjs --mode=push');
  assert.equal(pkg.scripts?.test, 'node scripts/run-verify-suite.mjs --mode=test');

  const preCommitHook = fs.readFileSync(path.join(REPO_ROOT, '.githooks', 'pre-commit'), 'utf8');
  const prePushHook = fs.readFileSync(path.join(REPO_ROOT, '.githooks', 'pre-push'), 'utf8');
  assert.match(preCommitHook, /npm run verify:commit/);
  assert.match(prePushHook, /npm run verify:push/);
  assert.equal(
    preCommitHook.includes('\r'),
    false,
    '.githooks/pre-commit must use LF line endings.',
  );
  assert.equal(prePushHook.includes('\r'), false, '.githooks/pre-push must use LF line endings.');
});

test('Suite 8 — Code Duplication & SonarCloud Type-2 CPD Parity Gate', () => {
  const repeatedCatalogSample = [
    'export const CATALOG = [',
    ...[1, 2, 3, 4, 5, 6, 7].map((idx) =>
      [
        '  {',
        `    key: 'item_${idx}',`,
        `    label: 'Label ${idx}',`,
        `    shortLabel: 'L${idx}',`,
        `    subtitle: 'Subtitle ${idx}',`,
        `    impact: 'Impact description ${idx}',`,
        '  },',
      ].join('\n'),
    ),
    '] as const;',
  ].join('\n');

  const intraFileClones = detectSonarCpdClones([
    {
      file: 'packages/shared/src/domain/sample-catalog.ts',
      content: repeatedCatalogSample,
    },
  ]);
  assert.ok(
    intraFileClones.length > 0,
    'Regression (character-presets.ts): must catch intra-file Type-2 literal-normalized clones.',
  );

  const crossFileA = [
    "import { z } from 'zod';",
    'export function buildHandlerA(input: string, flag: boolean): Record<string, unknown> {',
    '  const normalized = input.trim().toLowerCase();',
    '  if (!normalized) {',
    "    return { ok: false, code: 'EMPTY_A', message: 'A is empty' };",
    '  }',
    '  if (flag && normalized.length > 3) {',
    "    return { ok: true, code: 'LONG_A', value: normalized, source: 'alpha' };",
    '  }',
    "  return { ok: true, code: 'SHORT_A', value: normalized, source: 'alpha-default' };",
    '}',
  ].join('\n');
  const crossFileB = [
    "import { z } from 'zod';",
    'export function buildHandlerA(input: string, flag: boolean): Record<string, unknown> {',
    '  const normalized = input.trim().toLowerCase();',
    '  if (!normalized) {',
    "    return { ok: false, code: 'EMPTY_B', message: 'B is empty' };",
    '  }',
    '  if (flag && normalized.length > 3) {',
    "    return { ok: true, code: 'LONG_B', value: normalized, source: 'beta' };",
    '  }',
    "  return { ok: true, code: 'SHORT_B', value: normalized, source: 'beta-default' };",
    '}',
  ].join('\n');

  const crossFileClones = detectSonarCpdClones([
    { file: 'apps/api/src/a.ts', content: crossFileA },
    { file: 'apps/api/src/b.ts', content: crossFileB },
  ]);
  assert.ok(
    crossFileClones.some((clone) => clone.fileA !== clone.fileB),
    'Must catch cross-file Type-2 literal-normalized clones.',
  );

  const tupleCatalogSample = [
    'const TUPLES = [',
    ...[1, 2, 3, 4, 5, 6, 7].map(
      (idx) => `  ['k${idx}', 'L${idx}', 'S${idx}', 'Sub${idx}', 'Impact${idx}'],`,
    ),
    '] as const;',
    'export const CATALOG = TUPLES.map(([key, label, shortLabel, subtitle, impact]) => ({',
    '  key,',
    '  label,',
    '  shortLabel,',
    '  subtitle,',
    '  impact,',
    '}));',
  ].join('\n');
  assert.equal(
    detectSonarCpdClones([
      {
        file: 'packages/shared/src/domain/tuple-catalog.ts',
        content: tupleCatalogSample,
      },
    ]).length,
    0,
    'Tuple-mapped catalogs must produce 0 Type-2 CPD clones.',
  );

  const sharedImports = Array.from(
    { length: 12 },
    (_, idx) => `import { Sym${idx} } from './m${idx}';`,
  ).join('\n');
  assert.equal(
    detectSonarCpdClones([
      {
        file: 'apps/web/src/f1.ts',
        content: `${sharedImports}\nexport const a = 1;\n`,
      },
      {
        file: 'apps/web/src/f2.ts',
        content: `${sharedImports}\nexport const b = 2;\n`,
      },
    ]).length,
    0,
    'Identical import blocks must be ignored by CPD (matching SonarJS).',
  );

  const shortBlock = ['export function shortOne(x: number): number {', '  return x + 1;', '}'].join(
    '\n',
  );
  assert.equal(
    detectSonarCpdClones([
      { file: 'apps/web/src/s1.ts', content: shortBlock },
      { file: 'apps/web/src/s2.ts', content: shortBlock },
    ]).length,
    0,
    'Short blocks below 10 lines / 100 tokens must not trigger false positives.',
  );

  const { filesCount, clones } = scanRepositorySonarCpd(REPO_ROOT, ['apps', 'packages']);
  assert.ok(filesCount > 0, 'Expected TS/JS source files to be scanned for Type-2 CPD.');
  const cloneLines = clones
    .map(
      (c) =>
        `${c.fileA}:${c.startLineA}-${c.endLineA} <-> ${c.fileB}:${c.startLineB}-${c.endLineB}`,
    )
    .join('\n');
  assert.equal(
    clones.length,
    0,
    `Expected 0 Type-2 literal-normalized CPD clones across repository, found:\n${cloneLines}`,
  );

  assert.equal(isCpdTrackedFile('packages/shared/src/domain/character-presets.ts'), true);
  assert.equal(isCpdTrackedFile('packages/shared/src/domain/character-rules.spec.ts'), false);
  assert.equal(isCpdTrackedFile('apps/web/public/assets/draco/draco_decoder.js'), false);

  const sonarGateScript = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'sonar-quality-gate.mjs'),
    'utf8',
  );
  assert.match(sonarGateScript, /scanRepositorySonarCpd/);

  const fastCommitScript = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'verify-commit-fast.mjs'),
    'utf8',
  );
  assert.match(fastCommitScript, /detectSonarCpdClones/);
});

test('Suite 10 — Visual Anti-IP Regression Guard (Clean Atlas Backgrounds & Covenant Favicon)', () => {
  const report = auditGameBoundaries();
  assert.equal(report.violations.length, 0, `Boundary violations: ${report.violations.join('; ')}`);

  const bgDir = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'backgrounds');
  const bgFiles = fs.readdirSync(bgDir);
  assert.equal(
    bgFiles.some((f) =>
      /floresta-sol|cidade-anime|atlas-bosque-alvor|atlas-cidade-central/i.test(f),
    ),
    false,
  );
  const expectedSlugs = [
    'covenant-cidadela-costeira',
    'covenant-portal',
    'covenant-title',
    'covenant-character-creation',
    'covenant-hud',
    'covenant-account',
  ];
  for (const slug of expectedSlugs) {
    for (const variant of ['portrait', '1280', '1920']) {
      const variantPath = path.join(bgDir, `${slug}-${variant}.webp`);
      assert.equal(fs.existsSync(variantPath), true, `Variante ausente: ${slug}-${variant}`);
    }
  }
  const portraitBytes = fs.statSync(
    path.join(bgDir, 'covenant-cidadela-costeira-portrait.webp'),
  ).size;
  assert.equal(portraitBytes <= 150 * 1024, true, 'Variante mobile deve pesar no máximo 150 KiB');
  const accountSharpBytes = fs.statSync(path.join(bgDir, 'covenant-account-1920.webp')).size;
  assert.equal(
    accountSharpBytes >= 70 * 1024,
    true,
    'Porto ao Crepúsculo (1920) deve permanecer nítido (>= 70 KiB)',
  );

  const faviconSvg = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'favicon.svg'),
    'utf8',
  );
  assert.equal(/#dc2626[\s\S]*#f8fafc[\s\S]*#0f172a/i.test(faviconSvg), false);
  assert.equal(faviconSvg.includes('#3b7dd8'), true);
});

test('Suite 11 — Auth Autofill Semantics & Unit Test Environment Isolation Guard', () => {
  const angularJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'apps', 'web', 'angular.json'), 'utf8'),
  );
  const webArchitect = angularJson.projects['covenant-web'].architect;
  assert.equal(webArchitect.test.options.buildTarget, 'covenant-web:build:test');
  assert.equal(webArchitect.build.configurations.test.fileReplacements, undefined);

  const authDialogHtml = fs.readFileSync(
    path.join(
      REPO_ROOT,
      'apps',
      'web',
      'src',
      'app',
      'shared',
      'hud',
      'visitor-lock-dialog.component.html',
    ),
    'utf8',
  );
  assert.match(authDialogHtml, /id="cov-auth-player-name"[\s\S]*?autocomplete="nickname"/);
  assert.match(
    authDialogHtml,
    /id="cov-auth-email"[\s\S]*?\[autocomplete\]="mode\(\) === 'verify-email' \? 'email' : 'username'"/,
  );
});

test('Suite 12 — Cold-Load Protected Route Hydration & UI Regression Guards', () => {
  const uiGateSource = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'ui-quality-gate.mjs'),
    'utf8',
  );
  assert.equal(uiGateSource.includes('UNEXPECTED_ROUTE_REDIRECT'), true);

  const appConfigSource = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'web', 'src', 'app', 'app.config.ts'),
    'utf8',
  );
  assert.equal(appConfigSource.includes('restoreInitialSession'), true);

  const primitivesScss = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'web', 'src', 'styles', '_primitives.scss'),
    'utf8',
  );
  assert.match(primitivesScss, /\.cov-btn:disabled\s*\{[\s\S]*?opacity:\s*0\.82/);

  const sandboxScss = fs.readFileSync(
    path.join(
      REPO_ROOT,
      'apps',
      'web',
      'src',
      'app',
      'features',
      'world-sandbox',
      'world-sandbox-page.component.scss',
    ),
    'utf8',
  );
  assert.match(
    sandboxScss,
    /@media \(max-width:\s*47\.99rem\)[\s\S]*?inset-block-start:\s*9\.25rem/,
  );
});

test('MEL-08-INFRA — observabilidade usa só OTel/Grafana: reporter do Sentry não pode voltar sem decisão explícita', () => {
  for (const removed of ['sentry-error-reporter.service.ts', 'error-reporter.port.ts']) {
    assert.ok(
      !fs.existsSync(path.join(REPO_ROOT, 'apps', 'api', 'src', 'common', 'telemetry', removed)),
      `${removed} foi removido (ferramenta duplicada com a stack OTel/Grafana).`,
    );
  }
  for (const file of [
    path.join(REPO_ROOT, 'apps', 'api', 'src', 'config', 'env.schema.ts'),
    path.join(REPO_ROOT, 'apps', 'api', 'src', 'config', 'env-refinements.util.ts'),
    path.join(REPO_ROOT, '.env.example'),
    path.join(REPO_ROOT, 'packages', 'shared', 'src', 'schemas', 'health.schemas.ts'),
  ]) {
    assert.doesNotMatch(
      fs.readFileSync(file, 'utf8'),
      /SENTRY_|sentryEnabled/,
      `${path.relative(REPO_ROOT, file)} não deve reintroduzir variáveis/contratos do Sentry.`,
    );
  }
});

test('MEL-08-INFRA — OTel precisa iniciar antes do Nest/http, senão não há spans HTTP em produção', () => {
  const mainTs = fs.readFileSync(path.join(REPO_ROOT, 'apps', 'api', 'src', 'main.ts'), 'utf8');
  const firstImport = mainTs.split(/\r?\n/).find((line) => line.startsWith('import '));
  assert.equal(
    firstImport,
    "import './instrumentation';",
    "apps/api/src/main.ts deve importar './instrumentation' antes de '@nestjs/core' (HttpInstrumentation só patcha o http carregado depois do SDK).",
  );
  const instrumentation = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'api', 'src', 'instrumentation.ts'),
    'utf8',
  );
  assert.match(instrumentation, /bootstrapPreloadedOtel\(process\.env\)/);
});

test('MEL-16 — CodeQL SAST security invariants (anti-ReDoS logger, literal secure cookies, keyed crypto digests)', () => {
  assert.deepEqual(validateCodeqlSecurityInvariants(REPO_ROOT), []);
  assert.equal(
    findInsecureCookieCalls('auth.util.ts', "res.cookie('sid', v, { httpOnly: true, secure });")
      .length,
    1,
  );
  assert.equal(
    findInsecureCookieCalls(
      'auth.util.ts',
      "res.cookie('sid', v, { httpOnly: true, secure: true });",
    ).length,
    0,
  );
  const redosFindings = validateLoggerRedosSafety(
    String.raw`const PEM = /${['-----BEGIN', 'PRIVATE KEY-----'].join(' ')}[\s\S]*?${['-----END', 'PRIVATE KEY-----'].join(' ')}/;`,
    'logger.ts',
  );
  assert.equal(redosFindings.length, 1);
  assert.match(redosFindings[0], /\[\s*\\s\\S\]\*\?/);
  assert.deepEqual(validateLoggerRedosSafety('const safe = true;', 'logger.ts'), []);
  assert.equal(
    findCodeqlSensitiveAuthMethodNames('async promoteToAuthenticated(s: string) {', 's.ts').length,
    1,
  );
  assert.deepEqual(
    findCodeqlSensitiveAuthMethodNames('async promoteVerifiedSession(s: string) {', 's.ts'),
    [],
  );
  const securityParitySrc = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'security-parity-checks.mjs'),
    'utf8',
  );
  assert.deepEqual(
    checkTypeScriptParity('scripts/security-parity-checks.mjs', securityParitySrc),
    [],
  );
});

test('MEL-36..40 — auditoria de segurança (Compose/Dockerignore e deploy)', () => {
  assert.deepEqual(validateAuditSecurityInvariants(REPO_ROOT), []);
  assert.deepEqual(validateAuditAstInvariants(REPO_ROOT), []);
  assert.deepEqual(validateDeployWorkflowAndEdgeConfig(REPO_ROOT), []);
  assert.equal(
    findInfraHardeningViolations('environment:\n  PORT: 3000', 'node_modules\n').length,
    5,
  );
  assert.equal(
    findRealBffCookieContractViolations(
      "COOKIE_SECURE: 'true',",
      "cookies.some((c) => c.name === 'covenant_session' && c.httpOnly)",
    ).length,
    3,
  );
  assert.equal(
    findRealBffCookieContractViolations(
      "COOKIE_SECURE: 'false',",
      "cookies.some((c) => c.name === '__Host-covenant_session' && c.httpOnly && c.secure)",
    ).length,
    2,
  );
  assert.deepEqual(
    findRealBffCookieContractViolations(
      "COOKIE_SECURE: 'true',",
      "cookies.some((c) => c.name === '__Host-covenant_session' && c.httpOnly && c.secure)",
    ),
    [],
  );
  assert.deepEqual(
    findRealBffCookieContractViolations(
      "COOKIE_SECURE: 'false',",
      "cookies.some((c) => c.name === 'covenant_session' && c.httpOnly)",
    ),
    [],
  );
  assert.equal(findRealBffCookieContractViolations('const env = {};', '').length, 1);
});

test('Suite 7b — deploy.yml recusa workflow_run vindo de fork ou de PR', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-deploy-fork-'));
  try {
    const workflowsDir = path.join(fixtureRoot, '.github', 'workflows');
    fs.mkdirSync(workflowsDir, { recursive: true });
    const realDeploy = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'deploy.yml'),
      'utf8',
    );
    const unguarded = realDeploy
      .replace("github.event.workflow_run.event == 'push' &&", '')
      .replace('github.event.workflow_run.head_repository.full_name == github.repository &&', '');
    fs.writeFileSync(path.join(workflowsDir, 'deploy.yml'), unguarded);
    const errors = validateDeployWorkflowAndEdgeConfig(fixtureRoot).join('\n');
    assert.match(errors, /workflow_run\.event == 'push'/);
    assert.match(errors, /head_repository\.full_name == github\.repository/);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

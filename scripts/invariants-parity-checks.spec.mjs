import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  findApiProxyInvariantViolations,
  findAuthRefreshEpochViolations,
  findBackendFunctionShimViolations,
  findChangedAreasWorkflowRunViolations,
  findCryptoEnvelopeValidationViolations,
  findDevkitClaimViolations,
  findFarTerrainRevisionViolations,
  findInventoryVersionViolations,
  findKafkaRetryFallbackViolations,
  findMfaPreIncrementViolations,
  findOtpPreIncrementViolations,
  findPasskeyAndOAuthViolations,
  findSessionPromotionViolations,
  findWorldSyncSlotReservationViolations,
  validateProductionInvariants,
} from './invariants-parity-checks.mjs';
import {
  findAuthHardeningViolations,
  findBabylonGuardViolations,
  findDevkitRbacViolations,
  findMcpSandboxViolations,
  findWorkerScriptFetchViolations,
  validateAuditAstInvariants,
} from './invariants-audit-checks.mjs';
import { checkTypeScriptParity } from './sonar-ts-parity.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('MEL-49..56 — invariantes AST de produção (proxy, epoch, revisão, WS slot, sessão Lua, Kafka fallback, shims e workflow_run)', () => {
  assert.deepEqual(validateProductionInvariants(REPO_ROOT), []);

  assert.equal(
    findApiProxyInvariantViolations(
      'export async function proxyToApiOrigin() { isWebSocketUpgrade(req); if (location?.startsWith(upstreamBase.origin)) {} if (websocket) { return fetch(req); } }',
    ).length,
    4,
  );
  assert.equal(
    findAuthRefreshEpochViolations(
      'class S { private async executeRefresh() {\n  const x = await this.recovery.postRefreshToken();\n  return !!x;\n} }',
    ).length,
    1,
  );
  assert.equal(
    findAuthRefreshEpochViolations(
      'class S { private async executeRefresh() {\n  const e = this.sessionEpoch;\n  const x = await this.recovery.postRefreshToken();\n  if (e !== this.sessionEpoch) return false;\n  return !!x;\n} }',
    ).length,
    0,
  );
  assert.equal(findFarTerrainRevisionViolations('this.tiles.set(id, { revision: 0 });').length, 2);
  assert.equal(
    findWorldSyncSlotReservationViolations(
      'class G { async handleConnection(c) {\n  await this.auth();\n  this.connectionsByIp.set(ip, ipCount + 1);\n} }',
    ).length,
    2,
  );
  assert.equal(
    findWorldSyncSlotReservationViolations(
      'class G { async handleConnection(c) {\n  await this.auth();\n  if (!this.slots.reserve(c.id, ip)) return;\n} }',
    ).length,
    1,
  );
  assert.equal(
    findWorldSyncSlotReservationViolations(
      'class G { async handleConnection(c) {\n  if (!this.slots.reserve(c.id, ip)) return;\n  await this.auth();\n} }',
    ).length,
    0,
  );
  assert.equal(
    findSessionPromotionViolations(
      'class S { async promoteVerifiedSession() {\n  await this.redis.delKeys(k);\n  await this.redis.setJsonEx(n, 1, v);\n} }',
    ).length,
    2,
  );
  assert.equal(
    findKafkaRetryFallbackViolations(
      'class C { private async countFailedAttempt() {\n  return this.redis.incrementCounterWithTtl(k, 60).catch(() => 0);\n} }',
    ).length,
    2,
  );
  assert.equal(
    findBackendFunctionShimViolations(
      'apps/api/src/x.ts',
      "if (typeof this.redis.incrementCounterWithTtl !== 'function') return 0;",
    ).length,
    1,
  );
  assert.equal(
    findBackendFunctionShimViolations(
      'apps/api/src/x.ts',
      "// typeof this.redis.foo === 'function'\nconst ok = true;",
    ).length,
    0,
  );
  assert.equal(
    findChangedAreasWorkflowRunViolations(
      'githubGet(`/repos/${repo}/commits/${event.workflow_run.head_sha}`, token);',
    ).length,
    2,
  );
  assert.equal(
    findDevkitClaimViolations(
      "class R { updateThreadState() {} releaseThreadClaim() { const x = '__in_flight__'; } }",
      'settleDailyBudget().catch(() => undefined);',
    ).length,
    4,
  );
  assert.equal(
    findPasskeyAndOAuthViolations(
      'class P { updateUsage() { return prisma.accountPasskey.update({}); } }',
      "function f() { return 'conflict'; }",
    ).length,
    2,
  );
  assert.equal(
    findInventoryVersionViolations('class I { grantStarterKitOnce() { return true; } }').length,
    1,
  );
  assert.equal(
    findOtpPreIncrementViolations(
      'class O { async verifyAndConsumeOtp() { this.crypto.safeEqualHex(a, b); await this.redis.incrementCounterWithTtl(k, 1); } }',
    ).length,
    1,
  );
  assert.equal(
    findMfaPreIncrementViolations(
      'export async function assertMfaNotLocked() {}',
      'class M { confirmEnable() { this.verifyTotpWithReplayGuard(); } verifyChallengeAndPromote() {} disableTotp() {} }',
    ).length,
    5,
  );
  assert.equal(
    findCryptoEnvelopeValidationViolations(
      'class C { decryptString() { return createDecipheriv(a, k, iv); } }',
    ).length,
    1,
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/api/src/a.ts',
      'class Bridge { private readonly transportMode = "stdio"; private activeMode = "in-memory"; getTransportMode() { return this.activeMode; } }',
    ).some((f) => f.rule === 'typescript:S4275'),
    true,
  );
  assert.equal(
    checkTypeScriptParity(
      'apps/api/src/a.ts',
      'class Bridge { private readonly configuredMode = "stdio"; private activeMode = "in-memory"; getTransportMode() { return this.activeMode; } }',
    ).length,
    0,
  );
  assert.deepEqual(validateAuditAstInvariants(REPO_ROOT), []);
  assert.equal(
    findAuthHardeningViolations(
      "const o = { userVerification: 'required', requireUserVerification: true };",
      '// nota: não usar argon2 nem currentPassword aqui',
      'const opts = { requireUserVerification: true };',
    ).length,
    0,
  );
  assert.equal(
    findDevkitRbacViolations(
      "@Controller('x')",
      "const PLAYER_BASE_SCOPES = ['devkit:run'] as const;",
    ).length,
    3,
  );
  assert.equal(
    findMcpSandboxViolations('exec(x, { env: process.env })', 'ok', 'write()').length,
    6,
  );
  assert.equal(
    findBabylonGuardViolations('scene.enablePhysics();', 'void enableStageHavokPhysics(scene);')
      .length,
    2,
  );
  assert.equal(
    checkTypeScriptParity('apps/api/src/a.ts', 'const x = ok ? 1 : NaN;').some(
      (f) => f.rule === 'typescript:S7773',
    ),
    true,
  );
  assert.equal(
    checkTypeScriptParity('apps/api/src/a.ts', 'const x = ok ? 1 : Number.NaN;').length,
    0,
  );
});

test('Sonar math parity: flags `| 0` / `<< 0` (S7767) and sqrt of summed squares (S7769)', () => {
  const rulesFor = (code) => checkTypeScriptParity('apps/api/src/a.ts', code).map((f) => f.rule);

  assert.ok(rulesFor('const h = Math.imul(a | 0, 31);').includes('typescript:S7767'));
  assert.ok(rulesFor('const mask = 1 << 0;').includes('typescript:S7767'));
  assert.deepEqual(rulesFor('const mask = 1 << 1;'), []);
  assert.ok(rulesFor('const d = Math.sqrt(x * x + z * z);').includes('typescript:S7769'));
  assert.ok(rulesFor('const d = Math.sqrt((v - 1) ** 2 + r * r);').includes('typescript:S7769'));
  assert.deepEqual(rulesFor('const h = Math.imul(a, 31) >>> 0;'), []);
  assert.deepEqual(rulesFor('const d = Math.hypot(x, z) + Math.sqrt(1 - x * x);'), []);
});

test('tssecurity:S8476 parity: workerScriptVersion validates same-origin, SAFE_WORKER_PATH and never calls fetch', () => {
  assert.equal(findWorkerScriptFetchViolations('fetch(url);').length, 3);
  assert.equal(
    findWorkerScriptFetchViolations(
      'const SAFE_WORKER_PATH = /^\\/[A-Za-z0-9._/-]+$/; if (parsed.origin !== origin) return null; fetch(parsed.pathname);',
    ).length,
    1,
  );
  assert.equal(
    findWorkerScriptFetchViolations(
      'const SAFE_WORKER_PATH = /^\\/[A-Za-z0-9._/-]+$/; if (parsed.origin !== origin) return null; globalThis.fetch(parsed.pathname);',
    ).length,
    1,
  );
  assert.equal(
    findWorkerScriptFetchViolations(
      'const SAFE_WORKER_PATH = /^\\/[A-Za-z0-9._/-]+$/; if (parsed.origin !== origin) return null; window.fetch(parsed.pathname);',
    ).length,
    1,
  );
  assert.equal(
    findWorkerScriptFetchViolations(
      "const SAFE_WORKER_PATH = /^\\/[A-Za-z0-9._/-]+$/; if (parsed.origin !== origin) return null; globalThis['fetch'](parsed.pathname);",
    ).length,
    1,
  );
  assert.equal(
    findWorkerScriptFetchViolations(
      'const SAFE_WORKER_PATH = /^\\/[A-Za-z0-9._/-]+$/; if (parsed.origin !== origin) return null; hash(parsed.pathname);',
    ).length,
    0,
  );
});

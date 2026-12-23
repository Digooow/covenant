import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  findInfraHardeningViolations,
  findRealBffCookieContractViolations,
  validateAuditSecurityInvariants,
} from './audit-parity-checks.mjs';
import { validateDeployWorkflowAndEdgeConfig } from './ci-parity-checks.mjs';
import { validateAuditAstInvariants } from './invariants-audit-checks.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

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

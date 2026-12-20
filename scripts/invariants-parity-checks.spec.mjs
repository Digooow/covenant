import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  findApiProxyInvariantViolations,
  findAuthRefreshEpochViolations,
  findChangedAreasWorkflowRunViolations,
  findFarTerrainRevisionViolations,
  findWorldSyncSlotReservationViolations,
  validateProductionInvariants,
} from './invariants-parity-checks.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('MEL-49..52 — invariantes de produção (api-proxy origin/timeout, refresh epoch, revisão monotônica, WS slot e workflow_run)', () => {
  assert.deepEqual(validateProductionInvariants(REPO_ROOT), []);

  assert.equal(
    findApiProxyInvariantViolations(
      'export async function proxyToApiOrigin() { isWebSocketUpgrade(req); if (location?.startsWith(upstreamBase.origin)) {} if (websocket) { return fetch(req); } }',
    ).length,
    4,
  );
  assert.equal(
    findAuthRefreshEpochViolations(
      'private async executeRefresh() {\n  const x = await this.recovery.postRefreshToken();\n  return !!x;\n}',
    ).length,
    1,
  );
  assert.equal(findFarTerrainRevisionViolations('this.tiles.set(id, { revision: 0 });').length, 2);
  assert.equal(
    findWorldSyncSlotReservationViolations(
      'async handleConnection(c) {\n  await this.auth();\n  this.connectionsByIp.set(ip, ipCount + 1);\n}',
    ).length,
    2,
  );
  assert.equal(
    findChangedAreasWorkflowRunViolations(
      'githubGet(`/repos/${repo}/commits/${event.workflow_run.head_sha}`, token);',
    ).length,
    2,
  );
});

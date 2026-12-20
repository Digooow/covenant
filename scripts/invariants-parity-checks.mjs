import fs from 'node:fs';
import path from 'node:path';

function readRepoFile(repoRoot, segments) {
  const fullPath = path.join(repoRoot, ...segments);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
}

function extractBalancedBlock(source, openBraceIndex) {
  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openBraceIndex + 1, i);
    }
  }
  return '';
}

export function findApiProxyInvariantViolations(proxySrc) {
  const errors = [];
  if (/location\?\.\s*startsWith\(\s*upstreamBase\.origin\s*\)/.test(proxySrc)) {
    errors.push(
      'api-proxy.ts must compare parsed URL .origin instead of location?.startsWith(upstreamBase.origin).',
    );
  }
  if (!/new URL\(\s*location\s*,\s*upstreamBase\s*\)/.test(proxySrc)) {
    errors.push('api-proxy.ts must parse Location redirects with new URL(location, upstreamBase).');
  }
  if (/isWebSocketUpgrade/.test(proxySrc) && !/AbortSignal\.timeout\(/.test(proxySrc)) {
    errors.push('api-proxy.ts must enforce AbortSignal.timeout on upstream requests.');
  }
  const proxyFnIdx = proxySrc.indexOf('export async function proxyToApiOrigin');
  const proxyBody = proxyFnIdx >= 0 ? proxySrc.slice(proxyFnIdx) : proxySrc;
  const wsIfMatch = /if\s*\(\s*websocket\s*\)\s*\{/.exec(proxyBody);
  if (wsIfMatch) {
    const wsBlock = extractBalancedBlock(proxyBody, wsIfMatch.index + wsIfMatch[0].length - 1);
    if (!/AbortSignal\.timeout\(/.test(wsBlock)) {
      errors.push('api-proxy.ts WebSocket upgrade fetch must enforce AbortSignal.timeout.');
    }
  }
  return errors;
}

export function findAuthRefreshEpochViolations(authStoreSrc) {
  const fnIdx = authStoreSrc.indexOf('executeRefresh(');
  const openBraceIdx = fnIdx >= 0 ? authStoreSrc.indexOf('{', fnIdx) : -1;
  if (openBraceIdx === -1) {
    return ['auth.store.ts must define executeRefresh().'];
  }
  const body = extractBalancedBlock(authStoreSrc, openBraceIdx);
  const errors = [];
  if (!/sessionEpoch/.test(body)) {
    errors.push('auth.store.ts executeRefresh() must guard stale responses using sessionEpoch.');
  }
  return errors;
}

export function findFarTerrainRevisionViolations(ringSrc) {
  const errors = [];
  if (/revision\s*:\s*0\b/.test(ringSrc)) {
    errors.push(
      'world-far-terrain.ring.ts must not reset tile revision to 0 (use a monotonic ring counter).',
    );
  }
  if (!/nextRevision/.test(ringSrc)) {
    errors.push('world-far-terrain.ring.ts must track a monotonic nextRevision counter.');
  }
  return errors;
}

export function findWorldSyncSlotReservationViolations(gatewaySrc) {
  const fnIdx = gatewaySrc.indexOf('handleConnection(');
  const openBraceIdx = fnIdx >= 0 ? gatewaySrc.indexOf('{', fnIdx) : -1;
  if (openBraceIdx === -1) {
    return ['world-sync.gateway.ts must define handleConnection().'];
  }
  const body = extractBalancedBlock(gatewaySrc, openBraceIdx);
  const reserveIdx = body.indexOf('reserveConnectionSlot(');
  const firstAwaitIdx = body.indexOf('await ');
  const errors = [];
  if (reserveIdx === -1) {
    errors.push(
      'world-sync.gateway.ts handleConnection() must call reserveConnectionSlot() before awaiting.',
    );
  } else if (firstAwaitIdx !== -1 && reserveIdx > firstAwaitIdx) {
    errors.push(
      'world-sync.gateway.ts handleConnection() must reserve the connection slot before the first await.',
    );
  }
  if (/this\.connectionsByIp\.set\(\s*ip\s*,\s*ipCount\s*\+\s*1\s*\)/.test(body)) {
    errors.push(
      'world-sync.gateway.ts must not overwrite connectionsByIp using a stale pre-await ipCount.',
    );
  }
  return errors;
}

export function findChangedAreasWorkflowRunViolations(changedAreasSrc) {
  const errors = [];
  if (/\/repos\/\$\{repo\}\/commits\/\$\{event\.workflow_run\.head_sha\}/.test(changedAreasSrc)) {
    errors.push(
      'ci-changed-areas.mjs must not diff workflow_run using only a single commit endpoint.',
    );
  }
  if (!/compare\/\$\{/.test(changedAreasSrc)) {
    errors.push(
      'ci-changed-areas.mjs must use GitHub compare API for multi-commit workflow_run diffs.',
    );
  }
  return errors;
}

const INVARIANT_FILES = {
  apiProxy: ['apps', 'web', 'cloudflare', 'api-proxy.ts'],
  authStore: ['apps', 'web', 'src', 'app', 'core', 'stores', 'auth.store.ts'],
  farTerrainRing: [
    'apps',
    'web',
    'src',
    'app',
    'features',
    'world-sandbox',
    'services',
    'world-far-terrain.ring.ts',
  ],
  worldSyncGateway: ['apps', 'api', 'src', 'modules', 'world', 'world-sync.gateway.ts'],
  changedAreas: ['scripts', 'ci-changed-areas.mjs'],
};

export function validateProductionInvariants(repoRoot) {
  const contents = {};
  const missing = [];
  for (const [key, segments] of Object.entries(INVARIANT_FILES)) {
    const src = readRepoFile(repoRoot, segments);
    if (src === null) missing.push(`Missing file for invariant check: ${segments.join('/')}`);
    else contents[key] = src;
  }
  if (missing.length > 0) return missing;

  return [
    ...findApiProxyInvariantViolations(contents.apiProxy),
    ...findAuthRefreshEpochViolations(contents.authStore),
    ...findFarTerrainRevisionViolations(contents.farTerrainRing),
    ...findWorldSyncSlotReservationViolations(contents.worldSyncGateway),
    ...findChangedAreasWorkflowRunViolations(contents.changedAreas),
  ];
}

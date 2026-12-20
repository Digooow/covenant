import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  collectBackendProdTsFiles,
  findCallableBody,
  firstNodePos,
  hasAnyNode,
  isCallTo,
  parseTsSource,
  walkAst,
} from './invariants-ast-utils.mjs';

import {
  findChangedAreasWorkflowRunViolations,
  findDevkitClaimViolations,
  findInventoryVersionViolations,
  findPasskeyAndOAuthViolations,
} from './invariants-domain-checks.mjs';

export {
  findChangedAreasWorkflowRunViolations,
  findDevkitClaimViolations,
  findInventoryVersionViolations,
  findPasskeyAndOAuthViolations,
} from './invariants-domain-checks.mjs';

function readRepoFile(repoRoot, segments) {
  const fullPath = path.join(repoRoot, ...segments);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
}

const EQUALITY_OPS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

function isFunctionTypeofComparison(node) {
  if (!ts.isBinaryExpression(node) || !EQUALITY_OPS.has(node.operatorToken.kind)) {
    return false;
  }
  const leftIsTypeofFn =
    ts.isTypeOfExpression(node.left) &&
    ts.isStringLiteral(node.right) &&
    node.right.text === 'function';
  const rightIsTypeofFn =
    ts.isTypeOfExpression(node.right) &&
    ts.isStringLiteral(node.left) &&
    node.left.text === 'function';
  return leftIsTypeofFn || rightIsTypeofFn;
}

export function findBackendFunctionShimViolations(rel, source) {
  const sf = parseTsSource(rel, source);
  const violations = [];
  walkAst(sf, (node) => {
    if (!isFunctionTypeofComparison(node)) {
      return;
    }
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    violations.push(
      `${rel}:${line} must not use typeof ... === 'function' shims in backend production code; make the port method required instead.`,
    );
  });
  return violations;
}

export function findApiProxyInvariantViolations(proxySrc) {
  const errors = [];
  const sf = parseTsSource('api-proxy.ts', proxySrc);
  const hasPrefixMatch = hasAnyNode(
    sf,
    (node) =>
      ts.isCallExpression(node) &&
      node.expression.getText(sf).replaceAll(/\s+/g, '') === 'location?.startsWith' &&
      node.arguments[0]?.getText(sf).replaceAll(/\s+/g, '') === 'upstreamBase.origin',
  );
  if (hasPrefixMatch) {
    errors.push(
      'api-proxy.ts must compare parsed URL .origin instead of location?.startsWith(upstreamBase.origin).',
    );
  }
  const hasSafeOriginUrl = hasAnyNode(
    sf,
    (node) =>
      ts.isNewExpression(node) &&
      node.expression.getText(sf) === 'URL' &&
      node.arguments?.length === 2 &&
      node.arguments[0].getText(sf) === 'location' &&
      node.arguments[1].getText(sf) === 'upstreamBase',
  );
  if (!hasSafeOriginUrl) {
    errors.push('api-proxy.ts must parse Location redirects with new URL(location, upstreamBase).');
  }
  const hasWsHelper = hasAnyNode(sf, (node) => isCallTo(node, 'isWebSocketUpgrade'));
  if (hasWsHelper && !hasAnyNode(sf, (node) => isCallTo(node, 'timeout'))) {
    errors.push('api-proxy.ts must enforce AbortSignal.timeout on upstream requests.');
  }
  const proxyBody = findCallableBody(sf, 'proxyToApiOrigin') ?? sf;
  walkAst(proxyBody, (node) => {
    if (
      ts.isIfStatement(node) &&
      node.expression.getText(sf).trim() === 'websocket' &&
      !hasAnyNode(node.thenStatement, (child) => isCallTo(child, 'timeout'))
    ) {
      errors.push('api-proxy.ts WebSocket upgrade fetch must enforce AbortSignal.timeout.');
    }
  });
  return errors;
}

export function findAuthRefreshEpochViolations(authStoreSrc) {
  const sf = parseTsSource('auth.store.ts', authStoreSrc);
  const body = findCallableBody(sf, 'executeRefresh');
  if (!body) {
    return ['auth.store.ts must define executeRefresh().'];
  }
  const firstAwait = firstNodePos(body, ts.isAwaitExpression);
  const epochBefore = firstNodePos(
    body,
    (node) =>
      ts.isIdentifier(node) &&
      node.text === 'sessionEpoch' &&
      (firstAwait === -1 || node.getStart() < firstAwait),
  );
  const epochAfter = firstNodePos(
    body,
    (node) =>
      ts.isIdentifier(node) &&
      node.text === 'sessionEpoch' &&
      firstAwait !== -1 &&
      node.getStart() > firstAwait,
  );
  if (epochBefore === -1 || (firstAwait !== -1 && epochAfter === -1)) {
    return [
      'auth.store.ts executeRefresh() must capture sessionEpoch before await and verify it after await.',
    ];
  }
  return [];
}

export function findFarTerrainRevisionViolations(ringSrc) {
  const sf = parseTsSource('world-far-terrain.ring.ts', ringSrc);
  const errors = [];
  const resetsZero = hasAnyNode(
    sf,
    (node) =>
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'revision' &&
      ts.isNumericLiteral(node.initializer) &&
      node.initializer.text === '0',
  );
  if (resetsZero) {
    errors.push(
      'world-far-terrain.ring.ts must not reset tile revision to 0 (use a monotonic ring counter).',
    );
  }
  if (!hasAnyNode(sf, (node) => ts.isIdentifier(node) && node.text === 'nextRevision')) {
    errors.push('world-far-terrain.ring.ts must track a monotonic nextRevision counter.');
  }
  return errors;
}

export function findWorldSyncSlotReservationViolations(gatewaySrc) {
  const sf = parseTsSource('world-sync.gateway.ts', gatewaySrc);
  const body = findCallableBody(sf, 'handleConnection');
  if (!body) {
    return ['world-sync.gateway.ts must define handleConnection().'];
  }
  const reservePos = firstNodePos(body, (node) => isCallTo(node, 'reserveConnectionSlot'));
  const firstAwaitPos = firstNodePos(body, ts.isAwaitExpression);
  const errors = [];
  if (reservePos === -1) {
    errors.push(
      'world-sync.gateway.ts handleConnection() must call reserveConnectionSlot() before awaiting.',
    );
  } else if (firstAwaitPos !== -1 && reservePos > firstAwaitPos) {
    errors.push(
      'world-sync.gateway.ts handleConnection() must reserve the connection slot before the first await.',
    );
  }
  const staleOverwrite = hasAnyNode(
    body,
    (node) =>
      isCallTo(node, 'set') &&
      node.arguments.length === 2 &&
      node.arguments[0].getText(sf).trim() === 'ip' &&
      node.arguments[1].getText(sf).replaceAll(/\s+/g, '') === 'ipCount+1',
  );
  if (staleOverwrite) {
    errors.push(
      'world-sync.gateway.ts must not overwrite connectionsByIp using a stale pre-await ipCount.',
    );
  }
  return errors;
}

export function findSessionPromotionViolations(sessionServiceSrc) {
  const sf = parseTsSource('session.service.ts', sessionServiceSrc);
  const body = findCallableBody(sf, 'promoteVerifiedSession');
  if (!body) {
    return ['session.service.ts must define promoteVerifiedSession().'];
  }
  const errors = [];
  const delPos = firstNodePos(body, (node) => isCallTo(node, 'delKeys'));
  const setPos = firstNodePos(body, (node) => isCallTo(node, 'setJsonEx'));
  if (delPos !== -1 && (setPos === -1 || delPos < setPos)) {
    errors.push(
      'session.service.ts promoteVerifiedSession() must never call delKeys before setJsonEx.',
    );
  }
  if (!hasAnyNode(body, (node) => isCallTo(node, 'promoteSession'))) {
    errors.push(
      'session.service.ts promoteVerifiedSession() must promote atomically via redis.promoteSession().',
    );
  }
  return errors;
}

export function findKafkaRetryFallbackViolations(consumerSrc) {
  const sf = parseTsSource('base-idempotent-kafka.consumer.ts', consumerSrc);
  const body = findCallableBody(sf, 'countFailedAttempt');
  if (!body) {
    return ['base-idempotent-kafka.consumer.ts must define countFailedAttempt().'];
  }
  const errors = [];
  const returnsZero = hasAnyNode(body, (node) => {
    if (!ts.isArrowFunction(node) && !ts.isReturnStatement(node)) {
      return false;
    }
    const text = node
      .getText(sf)
      .replaceAll(/^return\s+|;$/g, '')
      .trim();
    return /^(?:0|\(\)\s*=>\s*0)$/.test(text);
  });
  if (returnsZero) {
    errors.push(
      'base-idempotent-kafka.consumer.ts countFailedAttempt() must not return 0 on Redis error (poison pill loop).',
    );
  }
  if (!hasAnyNode(body, (node) => isCallTo(node, 'incrementLocalAttempt'))) {
    errors.push(
      'base-idempotent-kafka.consumer.ts countFailedAttempt() must use bounded incrementLocalAttempt() fallback.',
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
  sessionService: ['apps', 'api', 'src', 'modules', 'auth', 'session.service.ts'],
  kafkaConsumer: ['apps', 'api', 'src', 'modules', 'events', 'base-idempotent-kafka.consumer.ts'],
  devkitThreadRepo: [
    'apps',
    'api',
    'src',
    'modules',
    'devkit-agent',
    'devkit-thread.repository.ts',
  ],
  devkitTurnClaim: ['apps', 'api', 'src', 'modules', 'devkit-agent', 'devkit-turn-claim.util.ts'],
  passkeyRepo: ['apps', 'api', 'src', 'modules', 'auth', 'passkey.repository.ts'],
  accountOAuthRepo: ['apps', 'api', 'src', 'modules', 'auth', 'account-oauth.repository.ts'],
  inventoryRepo: ['apps', 'api', 'src', 'modules', 'inventory', 'inventory.repository.ts'],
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

  const shimViolations = collectBackendProdTsFiles(repoRoot).flatMap(({ fullPath, rel }) =>
    findBackendFunctionShimViolations(rel, fs.readFileSync(fullPath, 'utf8')),
  );

  return [
    ...findApiProxyInvariantViolations(contents.apiProxy),
    ...findAuthRefreshEpochViolations(contents.authStore),
    ...findFarTerrainRevisionViolations(contents.farTerrainRing),
    ...findWorldSyncSlotReservationViolations(contents.worldSyncGateway),
    ...findSessionPromotionViolations(contents.sessionService),
    ...findKafkaRetryFallbackViolations(contents.kafkaConsumer),
    ...findDevkitClaimViolations(contents.devkitThreadRepo, contents.devkitTurnClaim),
    ...findPasskeyAndOAuthViolations(contents.passkeyRepo, contents.accountOAuthRepo),
    ...findInventoryVersionViolations(contents.inventoryRepo),
    ...findChangedAreasWorkflowRunViolations(contents.changedAreas),
    ...shimViolations,
  ];
}

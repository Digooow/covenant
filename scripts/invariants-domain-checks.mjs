import ts from 'typescript';
import {
  findCallableBody,
  firstNodePos,
  hasAnyNode,
  isCallTo,
  parseTsSource,
} from './invariants-ast-utils.mjs';

export function findDevkitClaimViolations(repoSrc, claimUtilSrc) {
  const errors = [];
  const repoSf = parseTsSource('devkit-thread.repository.ts', repoSrc);
  if (hasAnyNode(repoSf, (node) => ts.isStringLiteral(node) && node.text === '__in_flight__')) {
    errors.push(
      'devkit-thread.repository.ts must use claimToken/claimExpiresAt instead of lastNode __in_flight__.',
    );
  }
  for (const methodName of ['updateThreadState', 'releaseThreadClaim']) {
    const body = findCallableBody(repoSf, methodName);
    if (!body || !hasAnyNode(body, (node) => ts.isIdentifier(node) && node.text === 'claimToken')) {
      errors.push(
        `devkit-thread.repository.ts ${methodName}() must fence mutations with claimToken.`,
      );
    }
  }
  const claimSf = parseTsSource('devkit-turn-claim.util.ts', claimUtilSrc);
  if (
    hasAnyNode(
      claimSf,
      (node) =>
        isCallTo(node, 'catch') &&
        node.arguments[0]?.getText(claimSf).replaceAll(/\s+/g, '') === '()=>undefined',
    )
  ) {
    errors.push(
      'devkit-turn-claim.util.ts must log failed settleDailyBudget calls instead of swallowing them.',
    );
  }
  return errors;
}

export function findPasskeyAndOAuthViolations(passkeyRepoSrc, oauthRepoSrc) {
  const errors = [];
  const passkeySf = parseTsSource('passkey.repository.ts', passkeyRepoSrc);
  const updateBody = findCallableBody(passkeySf, 'updateUsage');
  if (!updateBody || !hasAnyNode(updateBody, (node) => isCallTo(node, 'updateMany'))) {
    errors.push(
      'passkey.repository.ts updateUsage() must enforce monotonic counter via updateMany().',
    );
  }
  const oauthSf = parseTsSource('account-oauth.repository.ts', oauthRepoSrc);
  if (
    !hasAnyNode(oauthSf, (node) => ts.isStringLiteral(node) && node.text === 'username_conflict')
  ) {
    errors.push(
      'account-oauth.repository.ts must distinguish username_conflict from account_conflict on P2002.',
    );
  }
  return errors;
}

export function findInventoryVersionViolations(inventoryRepoSrc) {
  const sf = parseTsSource('inventory.repository.ts', inventoryRepoSrc);
  const body = findCallableBody(sf, 'grantStarterKitOnce');
  const readsVersion =
    body &&
    hasAnyNode(body, (node) => isCallTo(node, 'findUnique')) &&
    hasAnyNode(body, (node) => ts.isIdentifier(node) && node.text === 'inventoryVersion');
  return readsVersion
    ? []
    : ['inventory.repository.ts grantStarterKitOnce() must re-read inventoryVersion from the DB.'];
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

export function findOtpPreIncrementViolations(otpServiceSrc) {
  const sf = parseTsSource('otp.service.ts', otpServiceSrc);
  const body = findCallableBody(sf, 'verifyAndConsumeOtp');
  if (!body) {
    return ['otp.service.ts must define verifyAndConsumeOtp().'];
  }
  const incPos = firstNodePos(body, (node) => isCallTo(node, 'incrementCounterWithTtl'));
  const cmpPos = firstNodePos(body, (node) => isCallTo(node, 'safeEqualHex'));
  if (incPos === -1 || cmpPos === -1 || incPos > cmpPos) {
    return [
      'otp.service.ts verifyAndConsumeOtp() must call incrementCounterWithTtl() before safeEqualHex().',
    ];
  }
  return [];
}

export function findMfaPreIncrementViolations(mfaLockoutSrc, mfaTotpSrc) {
  const errors = [];
  const lockSf = parseTsSource('mfa-lockout.util.ts', mfaLockoutSrc);
  const reserveBody = findCallableBody(lockSf, 'reserveMfaAttempt');
  if (
    !reserveBody ||
    !hasAnyNode(reserveBody, (node) => isCallTo(node, 'incrementCounterWithTtl'))
  ) {
    errors.push('mfa-lockout.util.ts must atomically increment in reserveMfaAttempt().');
  }
  if (findCallableBody(lockSf, 'assertMfaNotLocked')) {
    errors.push('mfa-lockout.util.ts must not reintroduce GET-before-INCR assertMfaNotLocked().');
  }
  const totpSf = parseTsSource('mfa-totp.service.ts', mfaTotpSrc);
  for (const [methodName, verifier] of [
    ['confirmEnable', 'verifyTotpWithReplayGuard'],
    ['verifyChallengeAndPromote', 'verifyTotpWithReplayGuard'],
    ['disableTotp', 'isDisableAuthorized'],
  ]) {
    const body = findCallableBody(totpSf, methodName);
    const reservePos = body
      ? firstNodePos(body, (node) => isCallTo(node, 'reserveMfaAttempt'))
      : -1;
    const verifyPos = body ? firstNodePos(body, (node) => isCallTo(node, verifier)) : -1;
    if (reservePos === -1 || (verifyPos !== -1 && reservePos > verifyPos)) {
      errors.push(
        `mfa-totp.service.ts ${methodName}() must call reserveMfaAttempt() before ${verifier}().`,
      );
    }
  }
  return errors;
}

export const INVARIANT_FILES = {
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
  otpService: ['apps', 'api', 'src', 'modules', 'auth', 'otp.service.ts'],
  mfaLockout: ['apps', 'api', 'src', 'modules', 'auth', 'mfa-lockout.util.ts'],
  mfaTotp: ['apps', 'api', 'src', 'modules', 'auth', 'mfa-totp.service.ts'],
  cryptoService: ['apps', 'api', 'src', 'common', 'security', 'crypto.service.ts'],
  changedAreas: ['scripts', 'ci-changed-areas.mjs'],
};

export function findCryptoEnvelopeValidationViolations(cryptoSrc) {
  const sf = parseTsSource('crypto.service.ts', cryptoSrc);
  const body = findCallableBody(sf, 'decryptString');
  if (!body) {
    return ['crypto.service.ts must define decryptString().'];
  }
  const errors = [];
  const checksAuthTag = hasAnyNode(
    body,
    (node) => ts.isIdentifier(node) && node.text === 'authTagLength',
  );
  const checksIvLength = hasAnyNode(
    body,
    (node) =>
      ts.isPropertyAccessExpression(node) &&
      node.expression.getText(sf) === 'iv' &&
      node.name.text === 'length',
  );
  const checksTagLength = hasAnyNode(
    body,
    (node) =>
      ts.isPropertyAccessExpression(node) &&
      node.expression.getText(sf) === 'tag' &&
      node.name.text === 'length',
  );
  if (!checksAuthTag || !checksIvLength || !checksTagLength) {
    errors.push(
      'crypto.service.ts decryptString() must validate iv.length, tag.length, and authTagLength.',
    );
  }
  return errors;
}

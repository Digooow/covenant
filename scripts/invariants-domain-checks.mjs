import ts from 'typescript';
import { findCallableBody, hasAnyNode, isCallTo, parseTsSource } from './invariants-ast-utils.mjs';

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

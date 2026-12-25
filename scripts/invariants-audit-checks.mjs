import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { hasAnyNode, isCallTo, parseTsSource, walkAst } from './invariants-ast-utils.mjs';

function readRepoFile(repoRoot, segments) {
  const fullPath = path.join(repoRoot, ...segments);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
}

function unwrapExpression(node) {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isProdEnvComparison(node, sf) {
  if (
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
  ) {
    return false;
  }
  const left = node.left.getText(sf).replaceAll(/\s+/g, '');
  const right = node.right.getText(sf).replaceAll(/\s+/g, '');
  const matchesEnv = (expr) =>
    expr === 'process.env.NODE_ENV' || expr === "process.env['NODE_ENV']";
  const matchesProd = (expr) => expr === "'production'" || expr === '"production"';
  return (matchesEnv(left) && matchesProd(right)) || (matchesEnv(right) && matchesProd(left));
}

function hasProdEnvGuard(sf) {
  return hasAnyNode(sf, (node) => isProdEnvComparison(node, sf));
}

function hasDecoratorCall(sf, decoratorName, argPredicate) {
  return hasAnyNode(
    sf,
    (node) =>
      ts.isDecorator(node) &&
      ts.isCallExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === decoratorName &&
      node.expression.arguments.some((arg) => argPredicate(arg)),
  );
}

function hasObjectProp(sf, propName, valuePredicate) {
  return hasAnyNode(
    sf,
    (node) =>
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === propName &&
      valuePredicate(unwrapExpression(node.initializer)),
  );
}

function hasIdentifierRef(sf, name) {
  return hasAnyNode(sf, (node) => ts.isIdentifier(node) && node.text === name);
}

export function findDevkitRbacViolations(controllerSrc, rbacSrc) {
  const controllerSf = parseTsSource('devkit-agent.controller.ts', controllerSrc);
  const errors = [];
  if (
    !hasDecoratorCall(
      controllerSf,
      'Roles',
      (arg) => ts.isStringLiteral(arg) && arg.text === 'ADMIN',
    )
  ) {
    errors.push("devkit-agent.controller.ts must require @Roles('ADMIN').");
  }
  if (
    !hasDecoratorCall(
      controllerSf,
      'UseGuards',
      (arg) => ts.isIdentifier(arg) && arg.text === 'AdminMfaGuard',
    )
  ) {
    errors.push('devkit-agent.controller.ts must enforce AdminMfaGuard.');
  }

  const rbacSf = parseTsSource('rbac.schemas.ts', rbacSrc);
  let grantsDevkitRun = false;
  walkAst(rbacSf, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'PLAYER_BASE_SCOPES' &&
      node.initializer
    ) {
      const init = unwrapExpression(node.initializer);
      if (
        ts.isArrayLiteralExpression(init) &&
        init.elements.some((el) => ts.isStringLiteral(el) && el.text === 'devkit:run')
      ) {
        grantsDevkitRun = true;
      }
    }
  });
  if (grantsDevkitRun) {
    errors.push('PLAYER_BASE_SCOPES in rbac.schemas.ts must not grant devkit:run.');
  }
  return errors;
}

export function findMcpSandboxViolations(runnerSrc, glbSrc, textureSrc) {
  const errors = [];
  const runnerSf = parseTsSource('workspace-runner.service.ts', runnerSrc);
  if (
    hasObjectProp(
      runnerSf,
      'env',
      (init) => init.getText(runnerSf).replaceAll(/\s+/g, '') === 'process.env',
    )
  ) {
    errors.push('workspace-runner.service.ts must not pass raw process.env to subprocesses.');
  }
  if (!hasAnyNode(runnerSf, (node) => isCallTo(node, 'buildSanitizedWorkspaceEnv'))) {
    errors.push(
      'workspace-runner.service.ts must sanitize subprocess env via buildSanitizedWorkspaceEnv.',
    );
  }
  if (!hasProdEnvGuard(runnerSf)) {
    errors.push('workspace-runner.service.ts must fail closed when NODE_ENV === production.');
  }

  const glbSf = parseTsSource('glb-inspector.service.ts', glbSrc);
  if (!hasIdentifierRef(glbSf, 'ALLOWED_PUBLIC_ASSETS_PREFIX')) {
    errors.push('glb-inspector.service.ts must enforce ALLOWED_PUBLIC_ASSETS_PREFIX.');
  }

  const textureSf = parseTsSource('texture-toolkit.service.ts', textureSrc);
  if (!hasIdentifierRef(textureSf, 'ALLOWED_PUBLIC_ASSETS_PREFIX')) {
    errors.push('texture-toolkit.service.ts must enforce ALLOWED_PUBLIC_ASSETS_PREFIX.');
  }
  if (!hasProdEnvGuard(textureSf)) {
    errors.push('texture-toolkit.service.ts must block disk writes in production.');
  }
  return errors;
}

export function findAuthHardeningViolations(passkeySrc, totpSrc, passkeyWebAuthnSrc) {
  const errors = [];
  const passkeySf = parseTsSource('passkey.service.ts', passkeySrc);
  if (
    !hasObjectProp(
      passkeySf,
      'userVerification',
      (init) => ts.isStringLiteral(init) && init.text === 'required',
    )
  ) {
    errors.push("passkey.service.ts must enforce userVerification: 'required'.");
  }
  if (
    !hasObjectProp(
      passkeySf,
      'requireUserVerification',
      (init) => init.kind === ts.SyntaxKind.TrueKeyword,
    )
  ) {
    errors.push('passkey.service.ts must enforce requireUserVerification: true.');
  }

  const webAuthnSf = parseTsSource('passkey-webauthn.util.ts', passkeyWebAuthnSrc);
  if (
    !hasObjectProp(
      webAuthnSf,
      'requireUserVerification',
      (init) => init.kind === ts.SyntaxKind.TrueKeyword,
    )
  ) {
    errors.push(
      'passkey-webauthn.util.ts must enforce requireUserVerification: true on login assertions.',
    );
  }

  const totpSf = parseTsSource('mfa-totp.service.ts', totpSrc);
  const importsArgon2 = hasAnyNode(
    totpSf,
    (node) =>
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === 'argon2',
  );
  if (importsArgon2) {
    errors.push('mfa-totp.service.ts must not import argon2 for password-only MFA bypass.');
  }
  if (hasIdentifierRef(totpSf, 'currentPassword')) {
    errors.push(
      'mfa-totp.service.ts must require a TOTP or backup code (not currentPassword) to disable 2FA.',
    );
  }
  return errors;
}

export function findBabylonGuardViolations(physicsSrc, hologramSrc) {
  const errors = [];
  const physicsSf = parseTsSource('babylon-physics.util.ts', physicsSrc);
  const checksDisposed = hasAnyNode(
    physicsSf,
    (node) =>
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'scene' &&
      node.name.text === 'isDisposed',
  );
  if (!checksDisposed) {
    errors.push(
      'babylon-physics.util.ts must check scene.isDisposed around async Havok initialization.',
    );
  }

  const hologramSf = parseTsSource('character-hologram-babylon.renderer.ts', hologramSrc);
  let hasUncaughtHavok = false;
  walkAst(hologramSf, (node) => {
    if (!isCallTo(node, 'enableStageHavokPhysics')) {
      return;
    }
    const parent = node.parent;
    const isCaught =
      parent &&
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === node &&
      parent.name.text === 'catch' &&
      parent.parent &&
      ts.isCallExpression(parent.parent);
    if (!isCaught) {
      hasUncaughtHavok = true;
    }
  });
  if (hasUncaughtHavok) {
    errors.push(
      'character-hologram-babylon.renderer.ts must attach .catch(...) to enableStageHavokPhysics.',
    );
  }
  return errors;
}

function isFetchCall(node) {
  if (isCallTo(node, 'fetch')) return true;
  return (
    ts.isCallExpression(node) &&
    ts.isElementAccessExpression(node.expression) &&
    ts.isStringLiteral(node.expression.argumentExpression) &&
    node.expression.argumentExpression.text === 'fetch'
  );
}

export function findWorkerScriptFetchViolations(cacheStoreSrc) {
  const sf = parseTsSource('world-gen.cache.store.ts', cacheStoreSrc);
  const errors = [];
  if (!hasIdentifierRef(sf, 'SAFE_WORKER_PATH')) {
    errors.push('world-gen.cache.store.ts must validate worker paths against SAFE_WORKER_PATH.');
  }
  const checksOrigin = hasAnyNode(
    sf,
    (node) =>
      ts.isBinaryExpression(node) &&
      node.left.getText(sf).replaceAll(/\s+/g, '') === 'parsed.origin' &&
      node.right.getText(sf).replaceAll(/\s+/g, '') === 'origin',
  );
  if (!checksOrigin) {
    errors.push('world-gen.cache.store.ts must verify parsed.origin against origin.');
  }
  if (hasAnyNode(sf, (node) => isFetchCall(node))) {
    errors.push(
      'world-gen.cache.store.ts must not call fetch(...) (prevents tssecurity:S8476 regression).',
    );
  }
  return errors;
}

const AUDIT_AST_FILES = {
  devkitController: 'apps/api/src/modules/devkit-agent/devkit-agent.controller.ts',
  rbacSchemas: 'packages/shared/src/schemas/rbac.schemas.ts',
  mcpRunner: 'apps/mcp/src/services/workspace-runner.service.ts',
  mcpGlb: 'apps/mcp/src/services/glb-inspector.service.ts',
  mcpTexture: 'apps/mcp/src/services/texture-toolkit.service.ts',
  passkey: 'apps/api/src/modules/auth/passkey.service.ts',
  passkeyWebAuthn: 'apps/api/src/modules/auth/passkey-webauthn.util.ts',
  totp: 'apps/api/src/modules/auth/mfa-totp.service.ts',
  physics: 'apps/web/src/app/core/engine-ports/babylon-physics.util.ts',
  hologram:
    'apps/web/src/app/features/character-studio/services/character-hologram-babylon.renderer.ts',
  worldGenCacheStore: 'apps/web/src/app/features/world-sandbox/services/world-gen.cache.store.ts',
};

export function validateAuditAstInvariants(repoRoot) {
  const contents = {};
  const missing = [];
  for (const [key, relPath] of Object.entries(AUDIT_AST_FILES)) {
    const src = readRepoFile(repoRoot, relPath.split('/'));
    if (src === null) missing.push(`Missing file for audit AST check: ${relPath}`);
    else contents[key] = src;
  }
  if (missing.length > 0) return missing;

  return [
    ...findDevkitRbacViolations(contents.devkitController, contents.rbacSchemas),
    ...findMcpSandboxViolations(contents.mcpRunner, contents.mcpGlb, contents.mcpTexture),
    ...findAuthHardeningViolations(contents.passkey, contents.totp, contents.passkeyWebAuthn),
    ...findBabylonGuardViolations(contents.physics, contents.hologram),
    ...findWorkerScriptFetchViolations(contents.worldGenCacheStore),
  ];
}

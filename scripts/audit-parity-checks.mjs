import fs from 'node:fs';
import path from 'node:path';

function readRepoFile(repoRoot, segments) {
  const fullPath = path.join(repoRoot, ...segments);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
}

export function findInfraHardeningViolations(composeSrc, dockerignoreSrc) {
  const composeErrors = /COOKIE_SECURE\s*:/.test(composeSrc)
    ? []
    : ['docker-compose.yml api service must configure COOKIE_SECURE.'];
  const ignoredEntries = new Set(
    dockerignoreSrc
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#')),
  );
  const requiredIgnores = ['.agents', '.claude', '.cache', 'scripts'];
  const missing = requiredIgnores
    .filter((entry) => !ignoredEntries.has(entry))
    .map((entry) => `.dockerignore must exclude ${entry}.`);
  return [...composeErrors, ...missing];
}

export function findRealBffCookieContractViolations(runnerSrc, e2eSrc) {
  const secureMatch = /COOKIE_SECURE:\s*'(true|false)'/.exec(runnerSrc);
  if (!secureMatch) {
    return ['scripts/run-real-bff-e2e.mjs must explicitly set COOKIE_SECURE to true or false.'];
  }
  const expectedCookie = secureMatch[1] === 'true' ? '__Host-covenant_session' : 'covenant_session';
  const staleCookie = secureMatch[1] === 'true' ? 'covenant_session' : '__Host-covenant_session';
  const errors = [];
  if (!e2eSrc.includes(`'${expectedCookie}'`)) {
    errors.push(`apps/web/e2e/real-bff.e2e.ts must assert cookie '${expectedCookie}'.`);
  }
  if (e2eSrc.includes(`'${staleCookie}'`)) {
    errors.push(
      `apps/web/e2e/real-bff.e2e.ts must not assert '${staleCookie}' when COOKIE_SECURE='${secureMatch[1]}'.`,
    );
  }
  if (secureMatch[1] === 'true' && !e2eSrc.includes('c.secure')) {
    errors.push('apps/web/e2e/real-bff.e2e.ts must assert c.secure for __Host-covenant_session.');
  }
  return errors;
}

export function validateAuditSecurityInvariants(repoRoot) {
  const composeSrc = readRepoFile(repoRoot, ['infra', 'docker', 'docker-compose.yml']);
  const dockerignoreSrc = readRepoFile(repoRoot, ['.dockerignore']);
  const realBffRunnerSrc = readRepoFile(repoRoot, ['scripts', 'run-real-bff-e2e.mjs']);
  const realBffE2eSrc = readRepoFile(repoRoot, ['apps', 'web', 'e2e', 'real-bff.e2e.ts']);
  const missingErrors = [];
  if (composeSrc === null) {
    missingErrors.push('Missing file for audit check: infra/docker/docker-compose.yml');
  }
  if (dockerignoreSrc === null) {
    missingErrors.push('Missing file for audit check: .dockerignore');
  }
  if (realBffRunnerSrc === null) {
    missingErrors.push('Missing file for audit check: scripts/run-real-bff-e2e.mjs');
  }
  if (realBffE2eSrc === null) {
    missingErrors.push('Missing file for audit check: apps/web/e2e/real-bff.e2e.ts');
  }
  if (missingErrors.length > 0) {
    return missingErrors;
  }
  return [
    ...findInfraHardeningViolations(composeSrc, dockerignoreSrc),
    ...findRealBffCookieContractViolations(realBffRunnerSrc, realBffE2eSrc),
  ];
}

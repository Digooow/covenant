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

export function validateAuditSecurityInvariants(repoRoot) {
  const composeSrc = readRepoFile(repoRoot, ['infra', 'docker', 'docker-compose.yml']);
  const dockerignoreSrc = readRepoFile(repoRoot, ['.dockerignore']);
  const missingErrors = [];
  if (composeSrc === null) {
    missingErrors.push('Missing file for audit check: infra/docker/docker-compose.yml');
  }
  if (dockerignoreSrc === null) {
    missingErrors.push('Missing file for audit check: .dockerignore');
  }
  if (missingErrors.length > 0) {
    return missingErrors;
  }
  return findInfraHardeningViolations(composeSrc, dockerignoreSrc);
}

import fs from 'node:fs';
import path from 'node:path';

function collectApiTsFiles(dirPath, out = []) {
  if (!fs.existsSync(dirPath)) {
    return out;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectApiTsFiles(fullPath, out);
      continue;
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(fullPath);
    }
  }
  return out;
}

function extractCallSnippet(source, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openParenIdx, i + 1);
      }
    }
  }
  return source.slice(openParenIdx);
}

export function findInsecureCookieCalls(relPath, content) {
  const findings = [];
  let cursor = 0;
  while (cursor < content.length) {
    const callIdx = content.indexOf('.cookie(', cursor);
    if (callIdx === -1) {
      break;
    }
    const callBody = extractCallSnippet(content, callIdx + '.cookie'.length);
    if (!/\bsecure\s*:\s*true\b/.test(callBody) || !/\bhttpOnly\s*:\s*true\b/.test(callBody)) {
      findings.push(
        `${relPath}: cookie call must declare literal secure: true and httpOnly: true.`,
      );
    }
    cursor = callIdx + '.cookie('.length;
  }
  return findings;
}

export function validateLoggerRedosSafety(content, relPath) {
  const findings = [];
  if (content.includes(String.raw`[\s\S]*?`)) {
    findings.push(
      String.raw`${relPath}: backtracking multiline wildcard [\s\S]*? is forbidden (ReDoS).`,
    );
  }
  if (/\[A-Za-z0-9._%+-]+\+@\[A-Za-z0-9.-\]+\\\./.test(content)) {
    findings.push(`${relPath}: backtracking email regex is forbidden (ReDoS).`);
  }
  return findings;
}

export function validateCodeqlSecurityInvariants(repoRoot) {
  const errors = [];
  const apiSrcDir = path.join(repoRoot, 'apps', 'api', 'src');
  for (const filePath of collectApiTsFiles(apiSrcDir)) {
    const relPath = path.relative(repoRoot, filePath).replaceAll('\\', '/');
    const content = fs.readFileSync(filePath, 'utf8');
    errors.push(...findInsecureCookieCalls(relPath, content));
  }

  for (const relLogger of [
    'apps/api/src/common/telemetry/structured-logger.service.ts',
    'apps/api/src/common/telemetry/log-redactor.util.ts',
  ]) {
    const fullPath = path.join(repoRoot, relLogger);
    if (fs.existsSync(fullPath)) {
      errors.push(...validateLoggerRedosSafety(fs.readFileSync(fullPath, 'utf8'), relLogger));
    }
  }

  const cryptoPath = path.join(
    repoRoot,
    'apps',
    'api',
    'src',
    'common',
    'security',
    'crypto.service.ts',
  );
  if (fs.existsSync(cryptoPath)) {
    const cryptoSource = fs.readFileSync(cryptoPath, 'utf8');
    if (cryptoSource.includes('createHash(')) {
      errors.push(
        'apps/api/src/common/security/crypto.service.ts must use keyed HMAC (createHmac) instead of unkeyed createHash.',
      );
    }
  }

  const envSchemaPath = path.join(repoRoot, 'apps', 'api', 'src', 'config', 'env.schema.ts');
  if (fs.existsSync(envSchemaPath)) {
    const envSource = fs.readFileSync(envSchemaPath, 'utf8');
    if (!envSource.includes("env.NODE_ENV === 'production' && !env.COOKIE_SECURE")) {
      errors.push('env.schema.ts must require COOKIE_SECURE=true when NODE_ENV=production.');
    }
  }

  return errors;
}

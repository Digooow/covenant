import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findExecutable } from './resolve-executable.mjs';

const DEFAULT_HEADERS = Object.freeze({});
const DEFAULT_JSON_TIMEOUT_MS = 15_000;
const DEFAULT_TEXT_TIMEOUT_MS = 20_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function stripInlineComment(rawValue) {
  const commentIdx = rawValue.indexOf(' #');
  return commentIdx === -1 ? rawValue : rawValue.slice(0, commentIdx).trim();
}

function unwrapQuotes(rawValue) {
  if (rawValue.length < 2) {
    return rawValue;
  }
  const first = rawValue[0];
  const last = rawValue.at(-1);
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return rawValue.slice(1, -1);
  }
  return stripInlineComment(rawValue);
}

/** Parses one `.env` assignment line into `{ key, value }` or `null`. */
export function parseDotEnvLine(rawLine) {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }
  const normalized = trimmed.startsWith('export ')
    ? trimmed.slice('export '.length).trim()
    : trimmed;
  const eqIdx = normalized.indexOf('=');
  if (eqIdx <= 0) {
    return null;
  }
  const key = normalized.slice(0, eqIdx).trim();
  if (!/^[A-Za-z_]\w*$/.test(key)) {
    return null;
  }
  const rawValue = normalized.slice(eqIdx + 1).trim();
  return { key, value: unwrapQuotes(rawValue) };
}

/** Populates unset/empty keys in `targetEnv` from `<repoRoot>/.env`. */
export function loadLocalDotEnv(repoRoot, targetEnv = process.env) {
  const envPath = path.join(repoRoot, '.env');
  if (!fs.existsSync(envPath)) {
    return 0;
  }
  let loadedCount = 0;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const parsed = parseDotEnvLine(line);
    if (!parsed || targetEnv[parsed.key]?.trim()) {
      continue;
    }
    targetEnv[parsed.key] = parsed.value;
    loadedCount += 1;
  }
  return loadedCount;
}

export function runGitSafe(repoRoot, args) {
  const gitBin = findExecutable('git');
  if (!gitBin) {
    return '';
  }
  try {
    return execFileSync(gitBin, args, {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** Extracts `owner/repo` from HTTPS or SSH git remote URLs without regex backtracking. */
export function parseGithubSlug(remoteUrl) {
  const trimmed = (remoteUrl ?? '').trim();
  if (!trimmed) {
    return '';
  }
  const clean = trimmed.endsWith('.git') ? trimmed.slice(0, -4) : trimmed;
  if (clean.startsWith('https://') || clean.startsWith('http://')) {
    try {
      const parsed = new URL(clean);
      const parts = parsed.pathname.split('/').filter(Boolean);
      return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : '';
    } catch {
      return '';
    }
  }
  const colonIdx = clean.lastIndexOf(':');
  const pathPart = colonIdx === -1 ? clean : clean.slice(colonIdx + 1);
  const parts = pathPart.split('/').filter(Boolean);
  return parts.length >= 2 ? `${parts.at(-2)}/${parts.at(-1)}` : '';
}

export function inferGithubRepoFromGit(repoRoot) {
  return parseGithubSlug(runGitSafe(repoRoot, ['remote', 'get-url', 'origin']));
}

export function buildGithubHeaders(rawToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN) {
  const token = rawToken?.trim();
  if (!token) {
    return null;
  }
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'covenant-ci-tools',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function fetchWithValidatedResponse(url, headers, timeoutMs) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} from ${url}: ${body.slice(0, 300)}`);
  }
  return response;
}

export async function fetchJson(
  url,
  headers = DEFAULT_HEADERS,
  timeoutMs = DEFAULT_JSON_TIMEOUT_MS,
) {
  const response = await fetchWithValidatedResponse(url, headers, timeoutMs);
  return response.json();
}

/** Fetches plain text while stripping `Authorization` on cross-origin log redirects. */
export async function fetchTextFollowingSafeRedirects(
  url,
  headers = DEFAULT_HEADERS,
  timeoutMs = DEFAULT_TEXT_TIMEOUT_MS,
) {
  const initial = await fetch(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!REDIRECT_STATUSES.has(initial.status)) {
    if (!initial.ok) {
      const body = await initial.text().catch(() => '');
      throw new Error(`HTTP ${initial.status} from ${url}: ${body.slice(0, 300)}`);
    }
    return initial.text();
  }

  const location = initial.headers.get('location');
  if (!location) {
    throw new Error(`HTTP ${initial.status} redirect from ${url} missing Location header.`);
  }
  const sourceOrigin = new URL(url).origin;
  const targetUrl = new URL(location, sourceOrigin);
  const nextHeaders =
    targetUrl.origin === sourceOrigin
      ? headers
      : { 'User-Agent': 'covenant-ci-tools', Accept: 'text/plain' };
  const redirected = await fetchWithValidatedResponse(targetUrl.toString(), nextHeaders, timeoutMs);
  return redirected.text();
}

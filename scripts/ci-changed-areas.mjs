import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CHANGE_MODE = Object.freeze({ CI: 'ci', DEPLOY: 'deploy' });

const GITHUB_API_URL = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const FILES_PAGE_SIZE = 100;
const MAX_FILE_PAGES = 30;
const COMPARE_FILE_CAP = 300;
const NULL_SHA = /^0+$/;

const WEB_ONLY_PREFIXES = ['apps/web/'];
const API_ONLY_PREFIXES = ['apps/api/', 'apps/mcp/', 'infra/docker/'];
const DOCS_PREFIXES = ['docs/', '.claude/', '.agents/', '.gemini/'];
const DEPLOY_NEUTRAL_PREFIXES = ['scripts/'];
const DEPLOY_NEUTRAL_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/docs-gate.yml',
]);
const TEST_ONLY_PREFIXES = [
  'apps/web/e2e/',
  'apps/api/test/',
  'apps/mcp/test/',
  'packages/shared/test/',
];
const TEST_ONLY_FILES = new Set(['apps/web/playwright.config.ts']);
const TEST_FILE_PATTERN = /\.(?:spec|test|e2e)\.ts$/;
const API_SHARED_WEB_FILES = new Set(['apps/web/src/styles/_tokens.scss']);
const VALID_DEPLOY_TARGETS = new Set(['auto', 'api', 'web', 'all']);

const startsWithAny = (file, prefixes) => prefixes.some((prefix) => file.startsWith(prefix));

const isDocsFile = (file) => startsWithAny(file, DOCS_PREFIXES) || file.endsWith('.md');

const isTestOnlyFile = (file) =>
  startsWithAny(file, TEST_ONLY_PREFIXES) ||
  TEST_ONLY_FILES.has(file) ||
  TEST_FILE_PATTERN.test(file);

const isSharedWebAssetForApi = (file) => API_SHARED_WEB_FILES.has(file);

function classifyFile(file, mode) {
  // Imagem da API sai com INCLUDE_DEVKIT_DOCS=false e não copia scripts/:
  // mudanças só em docs ou scripts não exigem deploy (evita acordar o Neon à toa).
  if (isDocsFile(file)) {
    return { api: false, web: false };
  }
  if (
    mode === CHANGE_MODE.DEPLOY &&
    (startsWithAny(file, DEPLOY_NEUTRAL_PREFIXES) || DEPLOY_NEUTRAL_FILES.has(file))
  ) {
    return { api: false, web: false };
  }
  if (mode === CHANGE_MODE.DEPLOY && isTestOnlyFile(file)) {
    return { api: false, web: false };
  }
  if (isSharedWebAssetForApi(file)) {
    return { api: true, web: true };
  }
  if (startsWithAny(file, WEB_ONLY_PREFIXES)) {
    return { api: false, web: true };
  }
  if (startsWithAny(file, API_ONLY_PREFIXES)) {
    return { api: true, web: false };
  }
  return { api: true, web: true };
}

export function applyDeployTargetOverride(areas, target = 'auto') {
  const normalized = (target || 'auto').trim().toLowerCase();
  if (!VALID_DEPLOY_TARGETS.has(normalized)) {
    throw new Error(`Target de deploy inválido: ${target}. Use auto, api, web ou all.`);
  }
  if (normalized === 'api') {
    return { api: true, web: false };
  }
  if (normalized === 'web') {
    return { api: false, web: true };
  }
  if (normalized === 'all') {
    return { api: true, web: true };
  }
  return areas;
}

export function resolveChangedAreas(files, mode = CHANGE_MODE.CI) {
  if (!Array.isArray(files) || files.length === 0) {
    return { api: true, web: true };
  }
  return files.reduce(
    (areas, file) => {
      const fileAreas = classifyFile(file, mode);
      return {
        api: areas.api || fileAreas.api,
        web: areas.web || fileAreas.web,
      };
    },
    { api: false, web: false },
  );
}

async function githubGet(route, token) {
  const response = await fetch(`${GITHUB_API_URL}${route}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} em ${route}`);
  }
  return response.json();
}

async function listPullRequestFiles(repo, number, token, page = 1) {
  if (page > MAX_FILE_PAGES) {
    return null;
  }
  const route = `/repos/${repo}/pulls/${number}/files?per_page=${FILES_PAGE_SIZE}&page=${page}`;
  const batch = await githubGet(route, token);
  const files = batch.map((entry) => entry.filename);
  if (batch.length < FILES_PAGE_SIZE) {
    return files;
  }
  const rest = await listPullRequestFiles(repo, number, token, page + 1);
  return rest === null ? null : [...files, ...rest];
}

async function listPushFiles(repo, event, token) {
  if (!event.before || NULL_SHA.test(event.before)) {
    return [];
  }
  const comparison = await githubGet(
    `/repos/${repo}/compare/${event.before}...${event.after}`,
    token,
  );
  const files = (comparison.files ?? []).map((entry) => entry.filename);
  return files.length >= COMPARE_FILE_CAP ? [] : files;
}

async function listWorkflowRunFiles(repo, headSha, token) {
  const runsUrl = `/repos/${repo}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1`;
  const runs = await githubGet(runsUrl, token).catch(() => null);
  const baseSha = runs?.workflow_runs?.[0]?.head_sha;
  if (!baseSha || NULL_SHA.test(baseSha) || baseSha === headSha) {
    return [];
  }
  const comparison = await githubGet(`/repos/${repo}/compare/${baseSha}...${headSha}`, token).catch(
    () => null,
  );
  if (!comparison || !Array.isArray(comparison.files)) {
    return [];
  }
  const files = comparison.files.map((entry) => entry.filename);
  return files.length >= COMPARE_FILE_CAP ? [] : files;
}

export async function collectChangedFiles({ eventName, event, repo, token }) {
  if (eventName === 'pull_request') {
    const files = await listPullRequestFiles(repo, event.pull_request.number, token);
    return files ?? [];
  }
  if (eventName === 'push') {
    return listPushFiles(repo, event, token);
  }
  if (eventName === 'workflow_run' && event.workflow_run?.head_sha) {
    return listWorkflowRunFiles(repo, event.workflow_run.head_sha, token);
  }
  return [];
}

function readOption(argv, prefix, fallback) {
  const arg = argv.find((entry) => entry.startsWith(prefix));
  return arg?.slice(prefix.length) ?? fallback;
}

function readMode(argv) {
  const mode = readOption(argv, '--mode=', CHANGE_MODE.CI);
  if (!Object.values(CHANGE_MODE).includes(mode)) {
    throw new Error(`Modo desconhecido: ${mode}`);
  }
  return mode;
}

async function runCli() {
  const argv = process.argv.slice(2);
  const mode = readMode(argv);
  const target = readOption(argv, '--target=', 'auto');
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const files =
    mode === CHANGE_MODE.DEPLOY && target !== 'auto'
      ? []
      : await collectChangedFiles({
          eventName: process.env.GITHUB_EVENT_NAME,
          event,
          repo: process.env.GITHUB_REPOSITORY,
          token: process.env.GITHUB_TOKEN,
        });
  const baseAreas = resolveChangedAreas(files, mode);
  const areas =
    mode === CHANGE_MODE.DEPLOY ? applyDeployTargetOverride(baseAreas, target) : baseAreas;
  const lines = [`api=${areas.api}`, `web=${areas.web}`];
  console.log(
    `[ci-changed-areas] ${files.length} arquivos (${mode}, target=${target}): ${lines.join(' ')}`,
  );
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await runCli();
}

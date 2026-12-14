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
const DOCS_PREFIXES = ['docs/', '.claude/', '.agents/', '.gemini/', 'assets/krita-imagens/'];
const API_IMAGE_DOCS = new Set(['AGENTS.md', 'README.md']);
const API_SHARED_WEB_FILES = new Set(['apps/web/src/styles/_tokens.scss']);
const API_SHARED_WEB_PREFIXES = [
  'apps/web/public/assets/models/',
  'apps/web/public/assets/textures/',
  'apps/web/public/assets/game/',
];

const startsWithAny = (file, prefixes) => prefixes.some((prefix) => file.startsWith(prefix));

const isDocsFile = (file) => startsWithAny(file, DOCS_PREFIXES) || file.endsWith('.md');

const shipsInsideApiImage = (file) => file.startsWith('docs/') || API_IMAGE_DOCS.has(file);

const isSharedWebAssetForApi = (file) =>
  API_SHARED_WEB_FILES.has(file) || startsWithAny(file, API_SHARED_WEB_PREFIXES);

function classifyFile(file, mode) {
  if (mode === CHANGE_MODE.DEPLOY && shipsInsideApiImage(file)) {
    return { api: true, web: false };
  }
  if (isDocsFile(file)) {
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

export function isPullRequestMergeCommit(pulls, sha) {
  return pulls.some((pull) => pull.merged_at && pull.merge_commit_sha === sha);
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

async function detectPushFromMergedPullRequest(repo, sha, token) {
  const pulls = await githubGet(`/repos/${repo}/commits/${sha}/pulls`, token);
  return isPullRequestMergeCommit(pulls, sha);
}

async function collectChangeContext({ eventName, event, repo, token }) {
  if (eventName === 'pull_request') {
    const files = await listPullRequestFiles(repo, event.pull_request.number, token);
    return { files: files ?? [], prMerge: false };
  }
  if (eventName === 'push') {
    const [files, prMerge] = await Promise.all([
      listPushFiles(repo, event, token),
      detectPushFromMergedPullRequest(repo, event.after, token),
    ]);
    return { files, prMerge };
  }
  if (eventName === 'workflow_run' && event.workflow_run?.head_sha) {
    const commit = await githubGet(`/repos/${repo}/commits/${event.workflow_run.head_sha}`, token);
    const files = (commit.files ?? []).map((entry) => entry.filename);
    return {
      files: files.length >= COMPARE_FILE_CAP ? [] : files,
      prMerge: false,
    };
  }
  return { files: [], prMerge: false };
}

function readMode(argv) {
  const modeArg = argv.find((arg) => arg.startsWith('--mode='));
  const mode = modeArg?.slice('--mode='.length) ?? CHANGE_MODE.CI;
  if (!Object.values(CHANGE_MODE).includes(mode)) {
    throw new Error(`Modo desconhecido: ${mode}`);
  }
  return mode;
}

async function runCli() {
  const mode = readMode(process.argv.slice(2));
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const { files, prMerge } = await collectChangeContext({
    eventName: process.env.GITHUB_EVENT_NAME,
    event,
    repo: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
  });
  const areas = resolveChangedAreas(files, mode);
  const lines = [`api=${areas.api}`, `web=${areas.web}`, `pr_merge=${prMerge}`];
  console.log(`[ci-changed-areas] ${files.length} arquivos (${mode}): ${lines.join(' ')}`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await runCli();
}

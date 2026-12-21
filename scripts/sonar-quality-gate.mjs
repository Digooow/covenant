import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildGithubHeaders,
  fetchJson,
  loadLocalDotEnv,
  parseGithubSlug,
  runGitSafe,
} from './remote-env.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_SONAR_HOST = 'https://sonarcloud.io';
const DEFAULT_MIN_LINES = '10';
const DEFAULT_MIN_TOKENS = '100';
const DEFAULT_TIMEOUT_SEC = 420;
const DEFAULT_POLL_SEC = 15;
const DOCS_ONLY_GRACE_SEC = 45;
const IGNORED_IMPORT_PATTERN = String.raw`^import\s+[\s\S]*?from\s+['"][^'"]+['"];?$`;

function parsePositiveInt(rawValue, fallback) {
  if (!rawValue) {
    return fallback;
  }
  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function parseCliOptions(argv) {
  const options = {
    mode: 'remote',
    project: '',
    host: '',
    sha: '',
    pr: '',
    wait: false,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    pollSec: DEFAULT_POLL_SEC,
  };

  for (const arg of argv) {
    if (arg === '--wait') {
      options.wait = true;
      continue;
    }
    if (arg.startsWith('--mode=')) {
      options.mode = arg.slice('--mode='.length);
    } else if (arg.startsWith('--project=')) {
      options.project = arg.slice('--project='.length).trim();
    } else if (arg.startsWith('--host=')) {
      options.host = arg.slice('--host='.length).trim();
    } else if (arg.startsWith('--sha=')) {
      options.sha = arg.slice('--sha='.length).trim();
    } else if (arg.startsWith('--pr=')) {
      options.pr = arg.slice('--pr='.length).trim();
    } else if (arg.startsWith('--timeout-sec=')) {
      options.timeoutSec = parsePositiveInt(
        arg.slice('--timeout-sec='.length),
        DEFAULT_TIMEOUT_SEC,
      );
    } else if (arg.startsWith('--poll-sec=')) {
      options.pollSec = parsePositiveInt(arg.slice('--poll-sec='.length), DEFAULT_POLL_SEC);
    }
  }

  return options;
}

function splitCsv(value) {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function readSonarProperties(repoRoot) {
  const propertiesPath = path.join(repoRoot, '.sonarcloud.properties');
  const defaults = {
    sources: ['apps', 'packages'],
    exclusions: [
      'apps/api/prisma/migrations/**',
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/.angular/**',
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
    ],
    projectKey: '',
  };

  if (!fs.existsSync(propertiesPath)) {
    return defaults;
  }

  const lines = fs.readFileSync(propertiesPath, 'utf8').split(/\r?\n/);
  const map = new Map();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator === -1) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    const val = line.slice(separator + 1).trim();
    map.set(key, val);
  }

  const sourcesRaw = map.get('sonar.sources');
  const exclusions = [
    ...splitCsv(map.get('sonar.exclusions') ?? ''),
    ...splitCsv(map.get('sonar.cpd.exclusions') ?? ''),
  ];

  return {
    sources: sourcesRaw ? splitCsv(sourcesRaw) : defaults.sources,
    exclusions: exclusions.length > 0 ? Array.from(new Set(exclusions)) : defaults.exclusions,
    projectKey: map.get('sonar.projectKey') ?? '',
  };
}

function trimTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}

function inferProjectKeyFromGit() {
  const remoteUrl = runGitSafe(REPO_ROOT, ['remote', 'get-url', 'origin']);
  const slug = parseGithubSlug(remoteUrl);
  return slug ? slug.replace('/', '_') : '';
}

function unwrapMarkdownLink(value) {
  if (!value.startsWith('[') || !value.endsWith(')')) {
    return { value, unwrappedMarkdown: false };
  }
  const sep = value.indexOf('](');
  if (sep <= 0) {
    return { value, unwrappedMarkdown: false };
  }
  const target = value.slice(sep + 2, -1).trim();
  if (!target) {
    return { value, unwrappedMarkdown: false };
  }
  return { value: target, unwrappedMarkdown: true };
}

function unwrapEnclosingPair(value, openChar, closeChar) {
  if (value.length >= 2 && value.startsWith(openChar) && value.endsWith(closeChar)) {
    return value.slice(1, -1).trim();
  }
  return value;
}

export function resolveHostUrl(cliHost, envHost = process.env.SONAR_HOST_URL) {
  const raw = (cliHost || envHost || '').trim() || DEFAULT_SONAR_HOST;
  let candidate = unwrapEnclosingPair(raw, '"', '"');
  candidate = unwrapEnclosingPair(candidate, "'", "'");
  candidate = unwrapEnclosingPair(candidate, '<', '>');
  const markdownResult = unwrapMarkdownLink(candidate);
  candidate = markdownResult.value;
  if (markdownResult.unwrappedMarkdown) {
    console.warn(
      `[sonar-gate] SONAR_HOST_URL está em formato Markdown (${raw}); atualize a variável nas Repository Variables para a URL pura ${trimTrailingSlashes(candidate)}.`,
    );
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(
      `Invalid SONAR_HOST_URL "${raw}": expected a valid https:// URL (e.g. ${DEFAULT_SONAR_HOST}).`,
    );
  }
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error(`Unsafe SONAR_HOST_URL protocol: ${parsed.protocol}`);
  }
  return trimTrailingSlashes(candidate);
}

function resolveProjectKey(cliProject, propsKey) {
  const resolved =
    cliProject || process.env.SONAR_PROJECT_KEY || propsKey || inferProjectKeyFromGit();

  if (!resolved) {
    throw new Error(
      'Unable to resolve Sonar project key. Pass --project=<key> or set SONAR_PROJECT_KEY.',
    );
  }
  return resolved;
}

async function runType1JscpdCheck(props, ignoredGlobs) {
  const { runJscpd } = await import('jscpd');
  const args = [
    '--format',
    'typescript,javascript,markup',
    '--min-lines',
    DEFAULT_MIN_LINES,
    '--min-tokens',
    DEFAULT_MIN_TOKENS,
    '--ignore',
    ignoredGlobs.join(','),
    '--ignore-pattern',
    IGNORED_IMPORT_PATTERN,
    '--threshold',
    '0',
    '--exit-code',
    '1',
    '--no-tips',
    '--reporters',
    'console',
    ...props.sources,
  ];
  console.log(
    `[sonar-gate:local] Running zero-duplication CPD check across: ${props.sources.join(', ')}`,
  );
  const result = runJscpd(args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    console.error(
      '[sonar-gate:local] FAILED: Code duplication detected. Refactor duplicated logic before committing or pushing.',
    );
    process.exitCode = 1;
    return false;
  }
  console.log('[sonar-gate:local] PASSED: 0 Type-1 jscpd duplicated blocks/lines detected.');
  return true;
}

async function runLocalDuplicationGate(props) {
  const { formatSonarCpdClone, scanRepositorySonarCpd } = await import('./sonar-cpd-parity.mjs');
  const ignoredGlobs = Array.from(
    new Set([
      ...props.exclusions,
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.angular/**',
      '**/*.scss',
      '**/*.css',
    ]),
  );
  if (!(await runType1JscpdCheck(props, ignoredGlobs))) {
    return;
  }
  const { filesCount, clones } = scanRepositorySonarCpd(REPO_ROOT, props.sources, props.exclusions);
  if (clones.length > 0) {
    console.error(
      `[sonar-gate:local] FAILED: ${clones.length} SonarCloud Type-2 (literal-normalized) CPD clone(s) detected:`,
    );
    for (const clone of clones) {
      console.error(`  - ${formatSonarCpdClone(clone)}`);
    }
    console.error(
      '[sonar-gate:local] Refactor repeated object catalogs or code blocks into tuple tables, factories, or shared helpers.',
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `[sonar-gate:local] PASSED: 0 Type-2 literal-normalized CPD clones across ${filesCount} TS/JS source files.`,
  );
}

async function runLocalSonarParityGate(props) {
  const { formatParityFinding, scanRepositoryParity } = await import('./sonar-parity-rules.mjs');
  const paritySources = Array.from(
    new Set([
      ...props.sources,
      'scripts',
      'infra',
      '.agents',
      '.claude',
      '.gemini',
      'docs',
      '.github',
    ]),
  );
  const { filesCount, findings } = scanRepositoryParity(REPO_ROOT, paritySources);
  if (findings.length > 0) {
    console.error(
      `[sonar-gate:local] FAILED: ${findings.length} SonarCloud parity issue(s) found:`,
    );
    for (const item of findings) {
      console.error(`  - ${formatParityFinding(item)}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `[sonar-gate:local] PASSED: 0 SonarCloud parity issues across ${filesCount} source files.`,
  );
}

function buildSonarHeaders() {
  const token = process.env.SONAR_TOKEN?.trim();
  if (!token) {
    return { Accept: 'application/json' };
  }
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function isSonarSourceFile(filePath, sources) {
  if (filePath === '.sonarcloud.properties') {
    return true;
  }
  return sources.some((source) => filePath === source || filePath.startsWith(`${source}/`));
}

async function detectSourcesChanged(options, sources) {
  const ghHeaders = buildGithubHeaders();
  const repo = process.env.GITHUB_REPOSITORY?.trim();

  if (ghHeaders && repo && options.pr) {
    const url = `https://api.github.com/repos/${repo}/pulls/${encodeURIComponent(options.pr)}/files?per_page=100`;
    try {
      const files = await fetchJson(url, ghHeaders);
      return Array.isArray(files)
        ? files.some((item) => isSonarSourceFile(item.filename ?? '', sources))
        : true;
    } catch {
      return true;
    }
  }

  if (ghHeaders && repo && options.sha) {
    const url = `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(options.sha)}`;
    try {
      const commit = await fetchJson(url, ghHeaders);
      const files = Array.isArray(commit?.files) ? commit.files : [];
      return files.some((item) => isSonarSourceFile(item.filename ?? '', sources));
    } catch {
      return true;
    }
  }

  const changedOutput = runGitSafe(REPO_ROOT, [
    'diff-tree',
    '--no-commit-id',
    '--name-only',
    '-r',
    options.sha || 'HEAD',
  ]);
  if (!changedOutput) {
    return true;
  }
  return changedOutput
    .split(/\r?\n/)
    .some((filePath) => isSonarSourceFile(filePath.trim(), sources));
}

async function readSonarCheckRun(sha) {
  const ghHeaders = buildGithubHeaders();
  const repo = process.env.GITHUB_REPOSITORY?.trim();
  if (!ghHeaders || !repo || !sha) {
    return null;
  }
  const url = `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(sha)}/check-runs?check_name=${encodeURIComponent('SonarCloud Code Analysis')}`;
  try {
    const payload = await fetchJson(url, ghHeaders);
    const runs = Array.isArray(payload?.check_runs) ? payload.check_runs : [];
    return runs[0] ?? null;
  } catch {
    return null;
  }
}

async function hasMatchingSonarAnalysis(hostUrl, projectKey, options, headers) {
  if (options.pr) {
    const url = `${hostUrl}/api/project_pull_requests/list?project=${encodeURIComponent(projectKey)}`;
    const payload = await fetchJson(url, headers);
    const prs = Array.isArray(payload?.pullRequests) ? payload.pullRequests : [];
    const match = prs.find((entry) => entry.key === String(options.pr));
    if (!match) {
      return false;
    }
    return !options.sha || match.commit?.sha === options.sha;
  }

  if (!options.sha) {
    return true;
  }

  const url = `${hostUrl}/api/project_analyses/search?project=${encodeURIComponent(projectKey)}&ps=10`;
  const payload = await fetchJson(url, headers);
  const analyses = Array.isArray(payload?.analyses) ? payload.analyses : [];
  return analyses.some((entry) => entry.revision === options.sha);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatSonarCeFailureHint(failedTask, visibility) {
  const errorMessage = String(failedTask?.errorMessage ?? '').trim();
  if (!errorMessage) {
    return '';
  }
  const locCapHit = /maximum allowed lines limit/i.test(errorMessage) && visibility !== 'public';
  const visibilityHint = locCapHit
    ? ` Project visibility on SonarCloud is "${visibility ?? 'unknown'}": switch it to "public" in SonarCloud Administration -> Permissions if the GitHub repo is public.`
    : '';
  return ` Compute Engine error: ${errorMessage.replaceAll(/\s+/g, ' ')}${visibilityHint}`;
}

async function readCeFailureHint(hostUrl, projectKey, headers) {
  try {
    const [actPayload, compPayload] = await Promise.all([
      fetchJson(
        `${hostUrl}/api/ce/activity?component=${encodeURIComponent(projectKey)}&status=FAILED,CANCELED&ps=1`,
        headers,
      ),
      fetchJson(
        `${hostUrl}/api/components/show?component=${encodeURIComponent(projectKey)}`,
        headers,
      ),
    ]);
    const latestTask = asArray(actPayload?.tasks)[0];
    return formatSonarCeFailureHint(latestTask, compPayload?.component?.visibility);
  } catch {
    return '';
  }
}

async function pollRemoteAnalysis({
  hostUrl,
  projectKey,
  options,
  sourcesChanged,
  deadlineMs,
  docsDeadlineMs,
  headers,
}) {
  if (Date.now() >= deadlineMs) {
    throw new Error(
      `Timed out after ${options.timeoutSec}s waiting for SonarCloud analysis for sha=${options.sha || 'unknown'}.`,
    );
  }

  const checkRun = await readSonarCheckRun(options.sha);
  if (checkRun?.status === 'completed') {
    if (
      checkRun.conclusion === 'failure' ||
      checkRun.conclusion === 'cancelled' ||
      checkRun.conclusion === 'timed_out'
    ) {
      const ceHint = await readCeFailureHint(hostUrl, projectKey, headers);
      throw new Error(
        `GitHub Check Run "SonarCloud Code Analysis" finished with conclusion=${checkRun.conclusion}.${ceHint}`,
      );
    }
    if (checkRun.conclusion === 'skipped' || checkRun.conclusion === 'neutral') {
      console.log(
        `[sonar-gate:remote] Check Run marked ${checkRun.conclusion}; proceeding to verify repository baseline.`,
      );
      return;
    }
  }

  const matched = await hasMatchingSonarAnalysis(hostUrl, projectKey, options, headers);
  if (matched) {
    console.log('[sonar-gate:remote] Matching SonarCloud analysis found.');
    return;
  }

  if (!sourcesChanged && Date.now() >= docsDeadlineMs) {
    console.log(
      '[sonar-gate:remote] No files changed under sonar.sources; verifying current SonarCloud project baseline.',
    );
    return;
  }

  await sleep(options.pollSec * 1000);
  await pollRemoteAnalysis({
    hostUrl,
    projectKey,
    options,
    sourcesChanged,
    deadlineMs,
    docsDeadlineMs,
    headers,
  });
}

async function waitForRemoteAnalysis(hostUrl, projectKey, options, sources, headers) {
  const sourcesChanged = await detectSourcesChanged(options, sources);
  const deadlineMs = Date.now() + options.timeoutSec * 1000;
  const docsDeadlineMs = Date.now() + DOCS_ONLY_GRACE_SEC * 1000;

  console.log(
    `[sonar-gate:remote] Waiting for SonarCloud analysis (sha=${options.sha || 'latest'}, pr=${options.pr || 'none'}, sourcesChanged=${sourcesChanged})...`,
  );

  await pollRemoteAnalysis({
    hostUrl,
    projectKey,
    options,
    sourcesChanged,
    deadlineMs,
    docsDeadlineMs,
    headers,
  });
}

function buildScopeQuery(options) {
  return options.pr ? `&pullRequest=${encodeURIComponent(options.pr)}` : '';
}

function extractMetricNumber(measure) {
  if (!measure) {
    return 0;
  }
  const raw = measure.value ?? measure.period?.value ?? '0';
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function evaluateStrictMetrics(measuresMap, isPullRequest) {
  const zeroMetrics = isPullRequest
    ? [
        'bugs',
        'vulnerabilities',
        'code_smells',
        'violations',
        'duplicated_lines',
        'duplicated_blocks',
        'new_violations',
        'new_duplicated_lines',
        'new_duplicated_blocks',
      ]
    : [
        'bugs',
        'vulnerabilities',
        'code_smells',
        'violations',
        'duplicated_lines',
        'duplicated_blocks',
      ];

  const failures = [];
  for (const key of zeroMetrics) {
    const value = extractMetricNumber(measuresMap.get(key));
    if (value > 0) {
      failures.push(`${key}=${value} (expected 0)`);
    }
  }
  return failures;
}

function printUnpushedWarning() {
  const aheadCountRaw = runGitSafe(REPO_ROOT, ['rev-list', '@{u}..HEAD', '--count']);
  const aheadCount = Number.parseInt(aheadCountRaw || '0', 10);
  if (aheadCount > 0) {
    console.warn(
      `[sonar-gate:remote] Note: local branch is ${aheadCount} commit(s) ahead of upstream. Remote metrics reflect the last pushed commit analyzed by SonarCloud.`,
    );
  }
}

async function printDuplicatedFiles(hostUrl, projectKey, scopeQuery, headers) {
  const treeUrl = `${hostUrl}/api/measures/component_tree?component=${encodeURIComponent(projectKey)}&metricKeys=duplicated_lines,duplicated_blocks&qualifiers=FIL&s=metric&metricSort=duplicated_lines&asc=false&ps=25${scopeQuery}`;
  const treePayload = await fetchJson(treeUrl, headers);
  const files = Array.isArray(treePayload?.components) ? treePayload.components : [];
  const offending = files.filter((file) => {
    const lines = file.measures?.find((item) => item.metric === 'duplicated_lines');
    return Number(lines?.value ?? 0) > 0;
  });

  if (offending.length === 0) {
    return;
  }

  console.error('[sonar-gate:remote] Files with code duplication:');
  for (const file of offending) {
    const lines = file.measures?.find((item) => item.metric === 'duplicated_lines')?.value ?? '0';
    const blocks = file.measures?.find((item) => item.metric === 'duplicated_blocks')?.value ?? '0';
    console.error(`  - ${file.path}: ${lines} lines (${blocks} blocks)`);
  }
}

async function fetchRemoteSnapshot(hostUrl, projectKey, scopeQuery, headers) {
  const metricKeys = [
    'alert_status',
    'bugs',
    'vulnerabilities',
    'code_smells',
    'security_hotspots',
    'duplicated_lines_density',
    'duplicated_lines',
    'duplicated_blocks',
    'violations',
    'new_violations',
    'new_duplicated_lines',
    'new_duplicated_blocks',
  ].join(',');

  const encodedKey = encodeURIComponent(projectKey);
  const [qualityGate, issues, hotspots, measures] = await Promise.all([
    fetchJson(
      `${hostUrl}/api/qualitygates/project_status?projectKey=${encodedKey}${scopeQuery}`,
      headers,
    ),
    fetchJson(
      `${hostUrl}/api/issues/search?componentKeys=${encodedKey}&resolved=false&ps=100${scopeQuery}`,
      headers,
    ),
    fetchJson(
      `${hostUrl}/api/hotspots/search?projectKey=${encodedKey}&status=TO_REVIEW&ps=100${scopeQuery}`,
      headers,
    ),
    fetchJson(
      `${hostUrl}/api/measures/component?component=${encodedKey}&metricKeys=${metricKeys}${scopeQuery}`,
      headers,
    ),
  ]);

  return { qualityGate, issues, hotspots, measures };
}

function printOpenFindings(openIssues, openHotspots) {
  if (openIssues.length > 0) {
    console.error('[sonar-gate:remote] Unresolved issues:');
    for (const issue of openIssues) {
      const filePath = String(issue.component ?? '')
        .split(':')
        .pop();
      const line = issue.line ?? '?';
      console.error(
        `  - [${issue.severity}/${issue.type}] ${issue.rule} at ${filePath}:${line} -> ${issue.message}`,
      );
    }
  }

  if (openHotspots.length > 0) {
    console.error('[sonar-gate:remote] Security hotspots to review:');
    for (const hotspot of openHotspots) {
      const filePath = String(hotspot.component ?? '')
        .split(':')
        .pop();
      const line = hotspot.line ?? '?';
      console.error(
        `  - [${hotspot.vulnerabilityProbability ?? 'HIGH'}] ${hotspot.ruleKey ?? 'hotspot'} at ${filePath}:${line} -> ${hotspot.message}`,
      );
    }
  }
}

export function enrichRemoteSonarError(
  error,
  hostUrl,
  projectKey,
  sonarToken = process.env.SONAR_TOKEN,
) {
  const message = String(error?.message ?? error);
  if (!/\bHTTP (?:401|403|404)\b/.test(message)) {
    return error instanceof Error ? error : new Error(message);
  }
  const hasToken = Boolean(sonarToken?.trim());
  const hint = hasToken
    ? `Verify that project "${projectKey}" exists on ${hostUrl} and that SONAR_TOKEN has Browse permission.`
    : `Project "${projectKey}" was not accessible anonymously on ${hostUrl}. For private repositories (or unlinked projects), import "${projectKey}" in SonarCloud (Free up to 50k private LOC) and configure SONAR_TOKEN.`;
  return new Error(`${message} | Hint: ${hint}`);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeRemoteSnapshot(snapshot) {
  const openIssues = asArray(snapshot.issues?.issues);
  const openHotspots = asArray(snapshot.hotspots?.hotspots);
  const measureList = asArray(snapshot.measures?.component?.measures);
  return {
    gateStatus: snapshot.qualityGate?.projectStatus?.status ?? 'UNKNOWN',
    openIssues,
    totalIssues: Number(snapshot.issues?.total ?? openIssues.length),
    openHotspots,
    totalHotspots: Number(snapshot.hotspots?.paging?.total ?? openHotspots.length),
    measuresMap: new Map(measureList.map((item) => [item.metric, item])),
  };
}

function evaluateRemoteSnapshot(snapshot, isPullRequest) {
  const { gateStatus, openIssues, totalIssues, openHotspots, totalHotspots, measuresMap } =
    normalizeRemoteSnapshot(snapshot);
  const failures = [];
  if (gateStatus !== 'OK') {
    failures.push(`qualityGate=${gateStatus} (expected OK)`);
  }
  if (totalIssues > 0) {
    failures.push(`openIssues=${totalIssues} (expected 0)`);
  }
  if (totalHotspots > 0) {
    failures.push(`securityHotspotsToReview=${totalHotspots} (expected 0)`);
  }
  failures.push(...evaluateStrictMetrics(measuresMap, isPullRequest));
  return { failures, openIssues, openHotspots, measuresMap };
}

async function runRemoteSonarGate(options, props) {
  const hostUrl = resolveHostUrl(options.host);
  const projectKey = resolveProjectKey(options.project, props.projectKey);
  const headers = buildSonarHeaders();
  const scopeQuery = buildScopeQuery(options);

  let snapshot;
  try {
    if (!options.wait) {
      printUnpushedWarning();
    } else {
      await waitForRemoteAnalysis(hostUrl, projectKey, options, props.sources, headers);
    }
    snapshot = await fetchRemoteSnapshot(hostUrl, projectKey, scopeQuery, headers);
  } catch (error) {
    throw enrichRemoteSonarError(error, hostUrl, projectKey);
  }

  const { failures, openIssues, openHotspots, measuresMap } = evaluateRemoteSnapshot(
    snapshot,
    Boolean(options.pr),
  );
  if (failures.length === 0) {
    console.log(
      `[sonar-gate:remote] PASSED (${projectKey}): Quality Gate OK, 0 issues, 0 hotspots, 0 duplicated lines/blocks.`,
    );
    return;
  }

  console.error(`[sonar-gate:remote] FAILED (${projectKey}): ${failures.join(' | ')}`);
  printOpenFindings(openIssues, openHotspots);

  const duplicatedLines = extractMetricNumber(measuresMap.get('duplicated_lines'));
  const newDuplicatedLines = extractMetricNumber(measuresMap.get('new_duplicated_lines'));
  if (duplicatedLines > 0 || newDuplicatedLines > 0) {
    await printDuplicatedFiles(hostUrl, projectKey, scopeQuery, headers);
  }
  process.exitCode = 1;
}

async function main() {
  const options = parseCliOptions(process.argv.slice(2));
  const props = readSonarProperties(REPO_ROOT);

  if (options.mode === 'local') {
    await runLocalDuplicationGate(props);
    if (process.exitCode !== 1) {
      await runLocalSonarParityGate(props);
    }
    return;
  }

  if (options.mode === 'remote') {
    loadLocalDotEnv(REPO_ROOT);
    await runRemoteSonarGate(options, props);
    return;
  }

  throw new Error(`Unsupported --mode="${options.mode}". Use --mode=local or --mode=remote.`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main();
  } catch (error) {
    console.error('[sonar-gate] Fatal error:', error?.message ?? error);
    process.exitCode = 1;
  }
}

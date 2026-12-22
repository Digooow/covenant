import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractFailureLogExcerpt, formatRunnerFailureHint } from './ci-remote-log.mjs';
import {
  buildGithubHeaders,
  fetchJson,
  fetchTextFollowingSafeRedirects,
  inferGithubRepoFromGit,
  loadLocalDotEnv,
} from './remote-env.mjs';

export { extractFailureLogExcerpt, formatRunnerFailureHint } from './ci-remote-log.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_RUN_LIMIT = 8;
const MAX_FAILED_LOGS_TO_FETCH = 3;
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'cancelled', 'action_required']);

function parsePositiveInt(raw, fallback) {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseCiCliOptions(argv) {
  const options = {
    repo: '',
    branch: '',
    runId: '',
    limit: DEFAULT_RUN_LIMIT,
    includeLogs: true,
    reportOnly: false,
  };
  for (const arg of argv) {
    if (arg === '--no-logs') {
      options.includeLogs = false;
    } else if (arg === '--report') {
      options.reportOnly = true;
    } else if (arg.startsWith('--repo=')) {
      options.repo = arg.slice('--repo='.length).trim();
    } else if (arg.startsWith('--branch=')) {
      options.branch = arg.slice('--branch='.length).trim();
    } else if (arg.startsWith('--run=')) {
      options.runId = arg.slice('--run='.length).trim();
    } else if (arg.startsWith('--limit=')) {
      options.limit = Math.min(
        30,
        parsePositiveInt(arg.slice('--limit='.length), DEFAULT_RUN_LIMIT),
      );
    }
  }
  return options;
}

export function selectTargetRun(runs, runIdArg = '') {
  if (!Array.isArray(runs) || runs.length === 0) {
    return null;
  }
  if (runIdArg) {
    return runs.find((run) => String(run.id) === String(runIdArg)) ?? null;
  }
  const firstFailed = runs.find((run) => FAILED_CONCLUSIONS.has(run.conclusion ?? ''));
  return firstFailed ?? runs[0];
}

export function enrichGithubRemoteError(error, repo, hasToken) {
  const message = String(error?.message ?? error);
  if (!/\bHTTP (?:401|403|404)\b/.test(message)) {
    return error instanceof Error ? error : new Error(message);
  }
  const hint = hasToken
    ? `Verify that GITHUB_TOKEN is valid and has Actions: Read + Metadata: Read on "${repo}".`
    : `Repository "${repo}" requires authentication. Add a read-only Fine-grained PAT (Actions: Read, Metadata: Read) as GITHUB_TOKEN in .env.`;
  return new Error(`${message} | Hint: ${hint}`);
}

function formatRunOutcome(run) {
  return run.status === 'completed' ? (run.conclusion ?? 'completed') : run.status;
}

function printRunsTable(runs) {
  console.log(`[ci-remote] Recent workflow runs (${runs.length}):`);
  for (const run of runs) {
    const shortSha = String(run.head_sha ?? '').slice(0, 7);
    const outcome = formatRunOutcome(run);
    console.log(
      `  - #${run.run_number ?? run.id} (id=${run.id}) [${outcome}] ${run.head_branch}@${shortSha} | ${run.name} -> ${run.display_title ?? ''}`,
    );
  }
}

function printFailedCheckRuns(checkRuns) {
  const failing = checkRuns.filter((item) => FAILED_CONCLUSIONS.has(item.conclusion ?? ''));
  if (failing.length === 0) {
    return;
  }
  console.log('[ci-remote] Failing commit check runs:');
  for (const check of failing) {
    const summary = check.output?.title || check.output?.summary || '';
    const summaryPart = summary ? ` -> ${summary.slice(0, 160)}` : '';
    const urlPart = check.html_url ? ` (${check.html_url})` : '';
    console.log(`  - ${check.name} [${check.conclusion}]${summaryPart}${urlPart}`);
  }
}

function printJobFailureLog(rawLog) {
  if (!rawLog) {
    return;
  }
  const excerpt = extractFailureLogExcerpt(rawLog);
  console.log('  --- Log excerpt ---');
  for (const line of excerpt) {
    console.log(`  | ${line}`);
  }
  const hint = formatRunnerFailureHint(excerpt);
  if (hint) {
    console.log(`  Hint: ${hint}`);
  }
}

async function fetchJobLogsMap(repo, logJobs, headers) {
  const logResults = await Promise.allSettled(
    logJobs.map((job) =>
      fetchTextFollowingSafeRedirects(
        `https://api.github.com/repos/${repo}/actions/jobs/${job.id}/logs`,
        headers,
      ),
    ),
  );
  const logsByJobId = new Map();
  for (let i = 0; i < logJobs.length; i += 1) {
    const settled = logResults[i];
    const fallback = `(unable to fetch log: ${settled?.reason?.message ?? 'unknown'})`;
    logsByJobId.set(logJobs[i].id, settled?.status === 'fulfilled' ? settled.value : fallback);
  }
  return logsByJobId;
}

async function printFailedJobsWithLogs(repo, failedJobs, headers, includeLogs) {
  const logJobs = includeLogs ? failedJobs.slice(0, MAX_FAILED_LOGS_TO_FETCH) : [];
  const logsByJobId = await fetchJobLogsMap(repo, logJobs, headers);

  for (const job of failedJobs) {
    console.log(`\n[ci-remote] Failed Job: ${job.name} (id=${job.id}, ${job.conclusion})`);
    console.log(`  URL: ${job.html_url}`);
    const failedSteps = (job.steps ?? []).filter((step) =>
      FAILED_CONCLUSIONS.has(step.conclusion ?? ''),
    );
    for (const step of failedSteps) {
      console.log(`  Failed Step ${step.number}: ${step.name} [${step.conclusion}]`);
    }
    printJobFailureLog(logsByJobId.get(job.id));
  }
}

async function fetchRunsOrSingle(repo, options, headers) {
  if (options.runId) {
    const singleRun = await fetchJson(
      `https://api.github.com/repos/${repo}/actions/runs/${encodeURIComponent(options.runId)}`,
      headers,
    );
    return [singleRun];
  }
  const branchQuery = options.branch ? `&branch=${encodeURIComponent(options.branch)}` : '';
  const payload = await fetchJson(
    `https://api.github.com/repos/${repo}/actions/runs?per_page=${options.limit}${branchQuery}`,
    headers,
  );
  return Array.isArray(payload?.workflow_runs) ? payload.workflow_runs : [];
}

function resolveRepoAndHeaders(options) {
  const repo =
    options.repo || process.env.GITHUB_REPOSITORY?.trim() || inferGithubRepoFromGit(REPO_ROOT);
  if (!repo) {
    throw new Error(
      'Unable to resolve GitHub repository. Pass --repo=owner/name or configure origin.',
    );
  }
  const headers = buildGithubHeaders();
  if (!headers) {
    throw new Error(
      `Missing GITHUB_TOKEN for "${repo}". Add a read-only Fine-grained PAT (Actions: Read, Metadata: Read, optional Checks: Read) as GITHUB_TOKEN in .env.`,
    );
  }
  return { repo, headers };
}

async function reportTargetRunDetails(repo, targetRun, options, headers) {
  const [jobsSettled, checksSettled] = await Promise.allSettled([
    fetchJson(
      `https://api.github.com/repos/${repo}/actions/runs/${targetRun.id}/jobs?per_page=100`,
      headers,
    ),
    fetchJson(
      `https://api.github.com/repos/${repo}/commits/${targetRun.head_sha}/check-runs?per_page=50`,
      headers,
    ),
  ]);

  if (jobsSettled.status === 'rejected') {
    throw enrichGithubRemoteError(jobsSettled.reason, repo, true);
  }

  const jobs = Array.isArray(jobsSettled.value?.jobs) ? jobsSettled.value.jobs : [];
  const failedJobs = jobs.filter((job) => FAILED_CONCLUSIONS.has(job.conclusion ?? ''));
  if (failedJobs.length > 0) {
    const runLabel = targetRun.run_number ?? targetRun.id;
    const shortSha = String(targetRun.head_sha).slice(0, 7);
    console.log(
      `\n[ci-remote] Inspecting run #${runLabel} (${targetRun.name}, ${targetRun.head_branch}@${shortSha})`,
    );
    await printFailedJobsWithLogs(repo, failedJobs, headers, options.includeLogs);
  }

  if (checksSettled.status === 'fulfilled') {
    const checkRuns = Array.isArray(checksSettled.value?.check_runs)
      ? checksSettled.value.check_runs
      : [];
    printFailedCheckRuns(checkRuns);
  }
}

async function runCli() {
  loadLocalDotEnv(REPO_ROOT);
  const options = parseCiCliOptions(process.argv.slice(2));
  const { repo, headers } = resolveRepoAndHeaders(options);

  let runs;
  try {
    runs = await fetchRunsOrSingle(repo, options, headers);
  } catch (error) {
    throw enrichGithubRemoteError(error, repo, true);
  }

  if (runs.length === 0) {
    console.log(`[ci-remote] No workflow runs found for ${repo}.`);
    return;
  }

  printRunsTable(runs);
  const targetRun = selectTargetRun(runs, options.runId);
  if (!targetRun) {
    throw new Error(`Workflow run ${options.runId} was not found in ${repo}.`);
  }

  await reportTargetRunDetails(repo, targetRun, options, headers);

  const latestOutcome = runs[0]?.conclusion ?? '';
  if (!options.reportOnly && FAILED_CONCLUSIONS.has(latestOutcome)) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await runCli();
  } catch (error) {
    console.error('[ci-remote] Fatal error:', error?.message ?? error);
    process.exitCode = 1;
  }
}

const ERROR_LINE_MARKERS = [
  '##[error]',
  'Process completed with exit code',
  'FAIL ',
  'FAILED',
  'AssertionError',
  'ERR!',
  'Error:',
  'fatal:',
  'SyntaxError:',
  'TypeError:',
];

const DOCKER_UNAVAILABLE_MARKERS = [
  'docker: command not found',
  'Cannot connect to the Docker daemon',
];

const RUNNER_DOCKER_HINT =
  'Runner self-hosted sem Docker: inicie o Docker Desktop no Windows e confirme `wsl -d Ubuntu -- docker version`; depois `gh run rerun <id> --failed`.';

const MAX_LOG_EXCERPT_LINES = 45;

function stripAnsiEscapes(rawText) {
  let cursor = 0;
  let output = '';
  while (cursor < rawText.length) {
    const escIdx = rawText.indexOf('\u001b[', cursor);
    if (escIdx === -1) {
      break;
    }
    output += rawText.slice(cursor, escIdx);
    let endIdx = escIdx + 2;
    while (endIdx < rawText.length) {
      const code = rawText.codePointAt(endIdx) ?? 0;
      endIdx += 1;
      if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
        break;
      }
    }
    cursor = endIdx;
  }
  return cursor === 0 ? rawText : `${output}${rawText.slice(cursor)}`;
}

function normalizeLogLine(rawLine) {
  const clean = stripAnsiEscapes(rawLine).trimEnd();
  if (clean.length > 29 && clean[4] === '-' && clean[10] === 'T' && clean[28] === ' ') {
    return clean.slice(29);
  }
  return clean;
}

function isErrorLine(line) {
  return ERROR_LINE_MARKERS.some((marker) => line.includes(marker));
}

export function extractFailureLogExcerpt(rawLog, maxLines = MAX_LOG_EXCERPT_LINES) {
  const lines = rawLog
    .split(/\r?\n/)
    .map((line) => normalizeLogLine(line))
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    return ['(empty job log)'];
  }

  let lastErrorIdx = -1;
  const errorSnippets = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (isErrorLine(lines[i])) {
      lastErrorIdx = i;
      errorSnippets.push(lines[i]);
    }
  }

  if (lastErrorIdx === -1) {
    return lines.slice(-maxLines);
  }

  const start = Math.max(0, lastErrorIdx - 18);
  const end = Math.min(lines.length, lastErrorIdx + 12);
  const cluster = lines.slice(start, end);
  const clusterSet = new Set(cluster);
  const earlierErrors = errorSnippets.filter((line) => !clusterSet.has(line)).slice(0, 8);
  return [...earlierErrors, ...cluster].slice(-maxLines);
}

export function formatRunnerFailureHint(logExcerpt) {
  if (!logExcerpt) {
    return null;
  }
  const normalized = Array.isArray(logExcerpt) ? logExcerpt.join('\n') : String(logExcerpt);
  const hasDockerIssue = DOCKER_UNAVAILABLE_MARKERS.some((marker) => normalized.includes(marker));
  return hasDockerIssue ? RUNNER_DOCKER_HINT : null;
}

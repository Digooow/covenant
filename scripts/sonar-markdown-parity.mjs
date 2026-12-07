import { lineNumberAt } from './secrets-parity-checks.mjs';

const CONFLICT_RE = /^(?:<{7}\s|>{7}\s|={7}$)/gm;
const BARE_URL_RE = /(?:^|[\s(])https?:\/\/\S+/;
const BACKTICK_SPAN_RE = /`[^`]{0,200}`/g;
const MD_LINK_RE = /\[[^\]]{0,200}\]\([^)]{0,400}\)/g;
const ANGLE_URL_RE = /<https?:\/\/[^>\s]+>/g;
const BARE_SHADOW_SPECIFIER = '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';

export function checkMergeConflictMarkers(rel, content) {
  const findings = [];
  for (const match of content.matchAll(CONFLICT_RE)) {
    findings.push({
      rule: 'policy:merge-conflict-markers',
      file: rel,
      line: lineNumberAt(content, match.index ?? 0),
      message: 'Unresolved Git merge conflict marker detected.',
    });
  }
  return findings;
}

function isHeadingLine(line) {
  return /^#{1,6}\s+\S/.test(line.trim());
}

function isTableLine(line) {
  const t = line.trim();
  return t.startsWith('|') && t.endsWith('|') && t.length > 2;
}

function checkBareUrls(rel, line, lineNumber, findings) {
  const clean = line
    .replaceAll(BACKTICK_SPAN_RE, ' ')
    .replaceAll(MD_LINK_RE, ' ')
    .replaceAll(ANGLE_URL_RE, ' ');
  if (BARE_URL_RE.test(clean)) {
    findings.push({
      rule: 'markdownlint:MD034',
      file: rel,
      line: lineNumber,
      message: 'Wrap bare URLs in <...> or markdown links [text](url).',
    });
  }
}

function checkBlanksAndUrls(rel, lines, idx, state, findings) {
  const line = lines[idx] ?? '';
  const trimmed = line.trim();
  const prevTrim = (lines[idx - 1] ?? '').trim();
  if (trimmed === '' && prevTrim === '' && idx > 1) {
    state.consecutiveBlanks += 1;
    if (state.consecutiveBlanks === 2) {
      findings.push({
        rule: 'markdownlint:MD012',
        file: rel,
        line: idx + 1,
        message: 'Collapse multiple consecutive blank lines into one.',
      });
    }
    return;
  }
  state.consecutiveBlanks = trimmed === '' ? 1 : 0;
  checkBareUrls(rel, line, idx + 1, findings);
}

function checkHeadingLine(rel, lines, idx, findings) {
  const line = lines[idx] ?? '';
  if (!isHeadingLine(line)) {
    return false;
  }
  const prevTrim = (lines[idx - 1] ?? '').trim();
  const nextTrim = (lines[idx + 1] ?? '').trim();
  const badAbove = idx > 0 && prevTrim !== '' && prevTrim !== '---';
  const badBelow = idx + 1 < lines.length && nextTrim !== '';
  if (badAbove || badBelow) {
    findings.push({
      rule: 'markdownlint:MD022',
      file: rel,
      line: idx + 1,
      message: 'Headings must be surrounded by blank lines.',
    });
  }
  return true;
}

function checkTableBlockLine(rel, lines, idx, findings) {
  const line = lines[idx] ?? '';
  if (!isTableLine(line)) {
    return false;
  }
  const prev = lines[idx - 1] ?? '';
  const next = lines[idx + 1] ?? '';
  const prevTrim = prev.trim();
  const nextTrim = next.trim();
  const missingAbove = idx > 0 && prevTrim !== '' && !isTableLine(prev);
  const missingBelow = idx + 1 < lines.length && nextTrim !== '' && !isTableLine(next);
  if (missingAbove || missingBelow) {
    findings.push({
      rule: 'markdownlint:MD058',
      file: rel,
      line: idx + 1,
      message: 'Markdown tables must be surrounded by blank lines.',
    });
  }
  return true;
}

function findBodyStartIndex(lines) {
  if (lines[0]?.trim() !== '---') {
    return 0;
  }
  let i = 1;
  while (i < lines.length && lines[i].trim() !== '---') {
    i += 1;
  }
  return i + 1;
}

function parseFenceMarker(trimmed) {
  if (!trimmed.startsWith('```') && !trimmed.startsWith('~~~')) {
    return null;
  }
  const ch = trimmed[0];
  let len = 0;
  while (len < trimmed.length && trimmed[len] === ch) {
    len += 1;
  }
  return { ch, len, lang: trimmed.slice(len).trim() };
}

function handleFenceStep(rel, lines, idx, fenceState, findings) {
  const trimmed = (lines[idx] ?? '').trim();
  const fence = parseFenceMarker(trimmed);
  if (!fence) {
    return false;
  }
  if (!fenceState.open) {
    if (idx > 0 && (lines[idx - 1] ?? '').trim() !== '') {
      findings.push({
        rule: 'markdownlint:MD031',
        file: rel,
        line: idx + 1,
        message: 'Fenced code block must have a blank line before it.',
      });
    }
    if (!fence.lang) {
      findings.push({
        rule: 'markdownlint:MD040',
        file: rel,
        line: idx + 1,
        message: 'Fenced code block must specify a language identifier.',
      });
    }
    fenceState.open = true;
    fenceState.ch = fence.ch;
    fenceState.len = fence.len;
    return true;
  }
  const closesCurrent = fence.ch === fenceState.ch && fence.len >= fenceState.len && !fence.lang;
  if (closesCurrent) {
    fenceState.open = false;
    if (idx + 1 < lines.length && (lines[idx + 1] ?? '').trim() !== '') {
      findings.push({
        rule: 'markdownlint:MD031',
        file: rel,
        line: idx + 1,
        message: 'Fenced code block must have a blank line after it.',
      });
    }
  }
  return true;
}

export function checkMarkdownParity(rel, content) {
  const findings = checkMergeConflictMarkers(rel, content);
  const lines = content.split(/\r?\n/);
  const fenceState = { open: false, ch: '', len: 0 };
  const blankState = { consecutiveBlanks: 0 };

  for (let i = findBodyStartIndex(lines); i < lines.length; i += 1) {
    const matchedFence = handleFenceStep(rel, lines, i, fenceState, findings);
    if (matchedFence || fenceState.open) {
      continue;
    }
    if (
      !checkHeadingLine(rel, lines, i, findings) &&
      !checkTableBlockLine(rel, lines, i, findings)
    ) {
      checkBlanksAndUrls(rel, lines, i, blankState, findings);
    }
  }
  return findings;
}

export function checkBareSideEffectImports(rel, content) {
  if (!rel.endsWith('.ts') || rel.endsWith('.spec.ts')) {
    return [];
  }
  const findings = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed.startsWith('import ') && trimmed.includes(BARE_SHADOW_SPECIFIER)) {
      findings.push({
        rule: 'build:ignored-bare-import',
        file: rel,
        line: i + 1,
        message:
          'Remove zero-side-effect bare import of shadowGeneratorSceneComponent (already imported by ShadowGenerator).',
      });
    }
  }
  return findings;
}

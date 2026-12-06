import { findLongDockerfileRunLines } from './docker-parity-checks.mjs';
import { lineNumberAt } from './secrets-parity-checks.mjs';

function stripCssComments(src) {
  return src
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, ' '))
    .replaceAll(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function consumeBalancedInterpolation(clean, startIdx) {
  let depth = 1;
  let i = startIdx + 2;
  let chunk = '#{';
  while (i < clean.length && depth > 0) {
    const ch = clean[i];
    chunk += ch;
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
    }
    i += 1;
  }
  return { chunk, nextIndex: i - 1 };
}

function recordScssDeclaration(statement, currentScope, startIndex, rel, content, findings) {
  if (
    !statement ||
    statement.startsWith('@') ||
    statement.startsWith('$') ||
    currentScope.selector.startsWith('@keyframes')
  ) {
    return;
  }
  const colonIdx = statement.indexOf(':');
  if (colonIdx <= 0) {
    return;
  }
  const prop = statement.slice(0, colonIdx).trim().toLowerCase();
  if (!/^[a-z-][a-z0-9-]*$/.test(prop) || prop.startsWith('--')) {
    return;
  }
  if (currentScope.props.has(prop)) {
    findings.push({
      rule: 'css:S4656',
      file: rel,
      line: lineNumberAt(content, startIndex),
      message: `Duplicate property "${prop}" in "${currentScope.selector}".`,
    });
    return;
  }
  currentScope.props.set(prop, startIndex);
}

function handleScssOpenBrace(state, rel, content, findings) {
  const sel = state.token.trim().replaceAll(/\s+/g, ' ');
  const parent = state.stack.at(-1);
  if (sel && !sel.startsWith('@') && !sel.includes('#{')) {
    if (parent.childSelectors.has(sel)) {
      findings.push({
        rule: 'css:S4666',
        file: rel,
        line: lineNumberAt(content, state.tokenStart),
        message: `Duplicate selector "${sel}" in the same scope.`,
      });
    } else {
      parent.childSelectors.set(sel, state.tokenStart);
    }
  }
  state.stack.push({ selector: sel, props: new Map(), childSelectors: new Map() });
  state.token = '';
}

function stepScssDelimiter(ch, state, rel, content, findings) {
  if (ch === '{' && state.parenDepth === 0) {
    handleScssOpenBrace(state, rel, content, findings);
    return true;
  }
  if (ch === '}' && state.parenDepth === 0) {
    if (state.stack.length > 1) {
      state.stack.pop();
    }
    state.token = '';
    return true;
  }
  if (ch === ';' && state.parenDepth === 0) {
    recordScssDeclaration(
      state.token.trim(),
      state.stack.at(-1),
      state.tokenStart,
      rel,
      content,
      findings,
    );
    state.token = '';
    return true;
  }
  return false;
}

function advanceScssInString(clean, i, state) {
  const ch = clean[i];
  if (ch === '\\') {
    state.token += ch + (clean[i + 1] ?? '');
    return i + 2;
  }
  if (ch === state.inString) {
    state.inString = null;
  }
  state.token += ch;
  return i + 1;
}

function advanceScssCodeChar(clean, i, state, rel, content, findings) {
  const ch = clean[i];
  if (ch === '"' || ch === "'") {
    state.inString = ch;
    state.token += ch;
    return i + 1;
  }
  if (ch === '#' && clean[i + 1] === '{') {
    const { chunk, nextIndex } = consumeBalancedInterpolation(clean, i);
    state.token += chunk;
    return nextIndex + 1;
  }
  if (ch === '(') {
    state.parenDepth += 1;
    state.token += ch;
    return i + 1;
  }
  if (ch === ')') {
    state.parenDepth = Math.max(0, state.parenDepth - 1);
    state.token += ch;
    return i + 1;
  }
  if (!stepScssDelimiter(ch, state, rel, content, findings)) {
    state.token += ch;
  }
  return i + 1;
}

function checkScssBlocks(rel, content, findings) {
  const clean = stripCssComments(content);
  const state = {
    stack: [{ selector: '<root>', props: new Map(), childSelectors: new Map() }],
    token: '',
    tokenStart: 0,
    inString: null,
    parenDepth: 0,
  };

  let i = 0;
  while (i < clean.length) {
    if (state.token.length === 0) {
      state.tokenStart = i;
    }
    i = state.inString
      ? advanceScssInString(clean, i, state)
      : advanceScssCodeChar(clean, i, state, rel, content, findings);
  }
}

export function checkScssParity(rel, content) {
  const findings = [];
  checkScssBlocks(rel, content, findings);

  if (rel.startsWith('apps/web/src/app/') && !/prefers-reduced-motion/.test(content)) {
    const motionMatch = /(?:^|[\s;{])(?:transition|animation)\s*:\s*(?!none\b)/m.exec(content);
    if (motionMatch) {
      findings.push({
        rule: 'css:S9440',
        file: rel,
        line: lineNumberAt(content, motionMatch.index),
        message:
          'Respect @media (prefers-reduced-motion: reduce) when declaring transitions/animations.',
      });
    }
  }

  return findings;
}

export function checkPythonParity(rel, content) {
  const findings = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const classMatch = /^\s*class\s+([A-Za-z_]\w*)\b/.exec(rawLine);
    if (classMatch && !/^_?[A-Z][a-zA-Z0-9]*$/.test(classMatch[1])) {
      findings.push({
        rule: 'python:S101',
        file: rel,
        line: i + 1,
        message: `Class name "${classMatch[1]}" must match CapWords naming convention.`,
      });
    }
    const normalized = trimmed.replaceAll(/\s+/g, ' ');
    if (normalized.startsWith('for ') && normalized.includes(' in list(')) {
      findings.push({
        rule: 'python:S7504',
        file: rel,
        line: i + 1,
        message:
          'Prefer tuple(...) or direct iteration over unnecessary list(...) copy in for loop.',
      });
    }
  }

  return findings;
}

export function checkDockerfileParity(rel, content) {
  return findLongDockerfileRunLines(content).map((violation) => ({
    rule: 'docker:S7020',
    file: rel,
    line: violation.line,
    message: `RUN line length ${violation.length} exceeds ${violation.maxLength} characters; split with backslash continuations.`,
  }));
}

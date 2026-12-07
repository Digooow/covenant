import {
  computePythonComplexity,
  extractParamNames,
  parsePythonFunctions,
  preparePythonScan,
  stripCommentsPreserveStrings,
} from './sonar-python-ast.mjs';

const PYTHON_MAX_PARAMS = 13;
const PYTHON_MAX_COMPLEXITY = 15;
const PYTHON_MIN_LITERAL_LEN = 5;
const PYTHON_LITERAL_REPEAT_LIMIT = 3;

function checkFunctionRules(rel, fn, findings) {
  const params = extractParamNames(fn.signature);
  if (params.length > PYTHON_MAX_PARAMS) {
    findings.push({
      rule: 'python:S107',
      file: rel,
      line: fn.line,
      message: `Function "${fn.name}" has ${params.length} parameters (max ${PYTHON_MAX_PARAMS}).`,
    });
  }
  const searchableBody = fn.rawBodyLines
    .map((line) => stripCommentsPreserveStrings(line))
    .join('\n');
  if (!/\b(?:locals|vars)\s*\(/.test(searchableBody)) {
    for (const param of params) {
      if (!param.startsWith('_') && !new RegExp(String.raw`\b${param}\b`).test(searchableBody)) {
        findings.push({
          rule: 'python:S1172',
          file: rel,
          line: fn.line,
          message: `Remove unused function parameter "${param}" in "${fn.name}".`,
        });
      }
    }
  }
  const complexity = computePythonComplexity(fn.bodyLines, fn.baseIndent);
  if (complexity > PYTHON_MAX_COMPLEXITY) {
    findings.push({
      rule: 'python:S3776',
      file: rel,
      line: fn.line,
      message: `Refactor "${fn.name}" to reduce Cognitive Complexity from ${complexity} to <= ${PYTHON_MAX_COMPLEXITY}.`,
    });
  }
}

function findNextNonEmptyIndex(lines, startIndex) {
  for (let i = startIndex; i < lines.length; i += 1) {
    if ((lines[i] ?? '').trim() !== '') {
      return i;
    }
  }
  return -1;
}

function isSimpleIfHeader(line) {
  const trimmed = line.trim();
  return trimmed.startsWith('if ') && trimmed.endsWith(':');
}

function leadingIndent(line) {
  let count = 0;
  while (count < line.length && (line[count] === ' ' || line[count] === '\t')) {
    count += 1;
  }
  return count;
}

function isCollapsibleNestedIf(lines, idx) {
  const line = lines[idx] ?? '';
  const outerIndent = leadingIndent(line);
  if (outerIndent === 0 || !isSimpleIfHeader(line)) {
    return false;
  }
  const innerIdx = findNextNonEmptyIndex(lines, idx + 1);
  if (innerIdx === -1) return false;
  const innerLine = lines[innerIdx] ?? '';
  const innerIndent = leadingIndent(innerLine);
  if (innerIndent <= outerIndent || !isSimpleIfHeader(innerLine)) {
    return false;
  }
  let k = innerIdx + 1;
  while (k < lines.length) {
    const t = (lines[k] ?? '').trim();
    if (t !== '' && leadingIndent(lines[k]) <= innerIndent) {
      break;
    }
    k += 1;
  }
  const afterLine = lines[k] ?? '';
  const afterTrim = afterLine.trim();
  if (!afterTrim) return true;
  return leadingIndent(afterLine) <= outerIndent && !/^(?:elif\b|else:)/.test(afterTrim);
}

function checkPythonCoreLineRules(rel, line, lineNumber, findings) {
  const trimmed = line.trim();
  const classMatch = /^\s*class\s+([A-Za-z_]\w*)\b/.exec(line);
  if (classMatch && !/^_?[A-Z][a-zA-Z0-9]*$/.test(classMatch[1])) {
    findings.push({
      rule: 'python:S101',
      file: rel,
      line: lineNumber,
      message: `Class name "${classMatch[1]}" must match CapWords convention.`,
    });
  }
  const compact = trimmed.replaceAll(/\s+/g, ' ');
  if (compact.startsWith('for ') && compact.endsWith(':') && /\bin list\([^)]+\):$/.test(compact)) {
    findings.push({
      rule: 'python:S7504',
      file: rel,
      line: lineNumber,
      message: 'Remove unnecessary list(...) copy in for loop.',
    });
  }
  if (hasFloatEqualityComparison(compact)) {
    findings.push({
      rule: 'python:S1244',
      file: rel,
      line: lineNumber,
      message: 'Avoid exact float equality checks (==/!=); prefer math.isclose(...).',
    });
  }
  if (/\bdict\s*\(\s*(?:\)|[A-Za-z_]\w*\s*=)/.test(trimmed)) {
    findings.push({
      rule: 'python:S7498',
      file: rel,
      line: lineNumber,
      message: 'Replace dict(...) constructor call with {...} dict literal.',
    });
  }
}

function hasFloatEqualityComparison(compact) {
  if (!compact.includes('==') && !compact.includes('!=')) {
    return false;
  }
  const parts = compact.split(/==|!=/);
  for (let i = 0; i < parts.length - 1; i += 1) {
    const left = parts[i].trimEnd();
    const right = parts[i + 1].trimStart();
    if (/\d\.\d$/.test(left) || /^\d+\.\d/.test(right) || /^\d\.\d/.test(right)) {
      return true;
    }
  }
  return false;
}

function hasChainedStartswith(compact) {
  const firstIdx = compact.indexOf('.startswith(');
  if (firstIdx === -1) return false;
  const secondIdx = compact.indexOf('.startswith(', firstIdx + 12);
  if (secondIdx === -1) return false;
  const between = compact.slice(firstIdx, secondIdx);
  if (!between.includes(' or ')) return false;
  const leftObj = compact.slice(0, firstIdx).split(/\W+/).pop();
  const rightObj = compact.slice(0, secondIdx).split(/\W+/).pop();
  return Boolean(leftObj && /^[A-Za-z_]\w*$/.test(leftObj) && leftObj === rightObj);
}

function checkPythonLocalAndControlFlow(rel, line, lines, idx, compact, findings) {
  const lineNumber = idx + 1;
  if (hasChainedStartswith(compact)) {
    findings.push({
      rule: 'python:S8513',
      file: rel,
      line: lineNumber,
      message: 'Replace chained startswith() calls with startswith((...)) tuple.',
    });
  }
  const ifTokens = compact.match(/\bif\b/g)?.length ?? 0;
  const elseTokens = compact.match(/\belse\b/g)?.length ?? 0;
  if (!isSimpleIfHeader(line) && ifTokens >= 2 && elseTokens >= 2 && compact.includes(' else ')) {
    findings.push({
      rule: 'python:S3358',
      file: rel,
      line: lineNumber,
      message: 'Extract nested ternary conditional expression into a helper or if/elif.',
    });
  }
  if (isCollapsibleNestedIf(lines, idx)) {
    findings.push({
      rule: 'python:S1066',
      file: rel,
      line: lineNumber + 1,
      message: 'Merge nested if statement with the enclosing if.',
    });
  }
  if (leadingIndent(line) >= 4) {
    const assign = /^([A-Z]\w*)\s*=[^=]/.exec(line.trim());
    if (assign && /[a-z]/.test(assign[1])) {
      findings.push({
        rule: 'python:S117',
        file: rel,
        line: lineNumber,
        message: `Rename local variable "${assign[1]}" to snake_case.`,
      });
    }
  }
}

function checkPythonStyleLineRules(rel, lines, idx, findings) {
  const line = lines[idx] ?? '';
  const trimmed = line.trim();
  if (!trimmed) return;
  const lineNumber = idx + 1;
  checkPythonCoreLineRules(rel, line, lineNumber, findings);

  const compact = trimmed.replaceAll(/\s+/g, ' ');
  if (/\bint\s*\(\s*round\s*\([^,)]+\)\s*\)/.test(trimmed)) {
    findings.push({
      rule: 'python:RUF046',
      file: rel,
      line: lineNumber,
      message: 'Remove redundant int(round(...)) cast; single-arg round() returns int.',
    });
  }
  if (/\bexcept\s+Exception\b/.test(trimmed)) {
    findings.push({
      rule: 'python:BLE001',
      file: rel,
      line: lineNumber,
      message: 'Catch specific exception types instead of blind Exception.',
    });
  }
  checkPythonLocalAndControlFlow(rel, line, lines, idx, compact, findings);
}

function checkRawContentRules(rel, content, literals, findings) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    if (/#\s*noqa(?::|\b)/.test(raw)) {
      findings.push({
        rule: 'python:RUF100',
        file: rel,
        line: i + 1,
        message: 'Remove # noqa suppression; fix the underlying rule directly.',
      });
    }
    if (
      /\bre\.(?:search|match|sub|compile)\(/.test(raw) &&
      /\(([A-Za-z])\|([A-Za-z])\)/.test(raw)
    ) {
      findings.push({
        rule: 'python:S6035',
        file: rel,
        line: i + 1,
        message: 'Replace single-character regex alternation (a|b) with character class [ab].',
      });
    }
    if (
      raw.includes(String.raw`r"(\d+)\.(\d+)"`) ||
      raw.includes(String.raw`r"0+(\d)"`) ||
      raw.includes(String.raw`r"\d+$"`)
    ) {
      findings.push({
        rule: 'python:S8786',
        file: rel,
        line: i + 1,
        message: 'Simplify regex to avoid super-linear backtracking (bound digits or use rstrip).',
      });
    }
  }
  const counts = new Map();
  for (const item of literals) {
    if (item.value.length < PYTHON_MIN_LITERAL_LEN || !/[ ./*]/.test(item.value)) {
      continue;
    }
    const prev = counts.get(item.value) ?? { count: 0, line: item.line };
    counts.set(item.value, { count: prev.count + 1, line: prev.line });
  }
  for (const [val, info] of counts.entries()) {
    if (info.count >= PYTHON_LITERAL_REPEAT_LIMIT) {
      findings.push({
        rule: 'python:S1192',
        file: rel,
        line: info.line,
        message: `Define a constant instead of duplicating literal "${val}" ${info.count} times.`,
      });
    }
  }
}

export function checkPythonParity(rel, content) {
  const findings = [];
  const { maskedLines, originalLines, literals } = preparePythonScan(content);
  for (let i = 0; i < maskedLines.length; i += 1) {
    checkPythonStyleLineRules(rel, maskedLines, i, findings);
  }
  for (const fn of parsePythonFunctions(maskedLines, originalLines)) {
    checkFunctionRules(rel, fn, findings);
  }
  checkRawContentRules(rel, content, literals, findings);
  return findings;
}

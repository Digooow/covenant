import { lineNumberAt } from './secrets-parity-checks.mjs';

const COGNITIVE_KEYWORDS = new Set(['if', 'elif', 'else', 'for', 'while', 'except']);
const TRIPLE_STRING_RE = /(?:[fFrRuUbB]{0,2})(?:"""[\s\S]*?"""|'''[\s\S]*?''')/g;
const SINGLE_STRING_RE = /(?:[fFrRuUbB]{0,2})(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*')/g;

function blankNonNewlines(text) {
  return text.replaceAll(/[^\r\n]/g, ' ');
}

function unquotePythonString(raw) {
  const quoteStart = raw.search(/['"]/);
  if (quoteStart === -1) {
    return '';
  }
  const quoted = raw.slice(quoteStart);
  if (quoted.startsWith('"""') || quoted.startsWith("'''")) {
    return quoted.slice(3, -3);
  }
  return quoted.slice(1, -1);
}

function maskTripleStrings(content, literals) {
  return content.replaceAll(TRIPLE_STRING_RE, (match, offset) => {
    const lineStart = content.lastIndexOf('\n', offset - 1) + 1;
    if (content.slice(lineStart, offset).trim() !== '') {
      literals.push({
        value: unquotePythonString(match),
        line: lineNumberAt(content, offset),
      });
    }
    return blankNonNewlines(match);
  });
}

function maskStringToken(line, i, lineIndex, literals) {
  const ch = line[i];
  if (ch !== '"' && ch !== "'") {
    return null;
  }
  SINGLE_STRING_RE.lastIndex = i;
  const m = SINGLE_STRING_RE.exec(line);
  SINGLE_STRING_RE.lastIndex = 0;
  if (!m || m.index !== i) {
    return null;
  }
  if (line.slice(0, i).trim() !== '') {
    literals.push({ value: unquotePythonString(m[0]), line: lineIndex + 1 });
  }
  return {
    length: m[0].length,
    masked: `'${' '.repeat(Math.max(0, m[0].length - 2))}'`,
  };
}

function maskLineCommentsAndStrings(line, lineIndex, literals) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '#') {
      return out + ' '.repeat(line.length - i);
    }
    const token = maskStringToken(line, i, lineIndex, literals);
    if (token) {
      out += token.masked;
      i += token.length;
      continue;
    }
    out += line[i];
    i += 1;
  }
  return out;
}

export function stripCommentsPreserveStrings(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

export function preparePythonScan(content) {
  const literals = [];
  const rawLines = maskTripleStrings(content, literals).split(/\r?\n/);
  const maskedLines = rawLines.map((line, idx) => maskLineCommentsAndStrings(line, idx, literals));
  const originalLines = content.split(/\r?\n/);
  return { maskedLines, originalLines, literals };
}

export function parsePythonFunctions(maskedLines, originalLines) {
  const functions = [];
  let i = 0;
  while (i < maskedLines.length) {
    const raw = maskedLines[i] ?? '';
    const m = /^([ \t]*)def\s+([A-Za-z_]\w*)\s*\(/.exec(raw);
    if (!m) {
      i += 1;
      continue;
    }
    const baseIndent = m[1].length;
    const sigLines = [raw];
    let sigEnd = i;
    while (sigEnd < maskedLines.length && !maskedLines[sigEnd].trimEnd().endsWith(':')) {
      sigEnd += 1;
      sigLines.push(maskedLines[sigEnd] ?? '');
    }
    let bodyEnd = sigEnd + 1;
    while (bodyEnd < maskedLines.length) {
      const line = maskedLines[bodyEnd];
      if (line.trim() !== '' && /^([ \t]*)/.exec(line)[1].length <= baseIndent) {
        break;
      }
      bodyEnd += 1;
    }
    functions.push({
      name: m[2],
      line: i + 1,
      baseIndent,
      signature: sigLines.join(' '),
      bodyLines: maskedLines.slice(sigEnd + 1, bodyEnd),
      rawBodyLines: originalLines.slice(sigEnd + 1, bodyEnd),
    });
    i = bodyEnd;
  }
  return functions;
}

export function splitTopLevelArgs(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch) && depth > 0) depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

export function extractParamNames(signature) {
  const start = signature.indexOf('(');
  const end = signature.lastIndexOf(')');
  if (start === -1 || end <= start) {
    return [];
  }
  const inner = signature.slice(start + 1, end).trim();
  if (!inner) {
    return [];
  }
  return splitTopLevelArgs(inner)
    .map((part) => part.trim())
    .filter((part) => part && part !== '/' && part !== '*' && !part.startsWith('*'))
    .map((part) => /^([A-Za-z_]\w*)/.exec(part)?.[1] ?? '')
    .filter((name) => name && name !== 'self' && name !== 'cls');
}

function countBooleanComplexity(line) {
  const ops = line.match(/\b(?:and|or)\b/g);
  if (!ops || ops.length === 0) {
    return 0;
  }
  let switches = 1;
  for (let idx = 1; idx < ops.length; idx += 1) {
    if (ops[idx] !== ops[idx - 1]) {
      switches += 1;
    }
  }
  return switches;
}

export function computePythonComplexity(bodyLines, baseIndent) {
  let complexity = 0;
  const indentStack = [];
  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const indent = /^([ \t]*)/.exec(line)[1].length - baseIndent;
    while (indentStack.length > 0 && indentStack.at(-1) >= indent) {
      indentStack.pop();
    }
    const kwMatch = /^(if|elif|else|for|while|except)\b/.exec(trimmed);
    if (kwMatch && COGNITIVE_KEYWORDS.has(kwMatch[1])) {
      const kw = kwMatch[1];
      complexity += kw === 'elif' || kw === 'else' ? 1 : 1 + indentStack.length;
      indentStack.push(indent);
    } else if (/^def\s+/.test(trimmed)) {
      indentStack.push(indent);
    } else if (/\bif\b.+\belse\b/.test(trimmed)) {
      complexity += 1;
    }
    complexity += countBooleanComplexity(trimmed);
  }
  return complexity;
}

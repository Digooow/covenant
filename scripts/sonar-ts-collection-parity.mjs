import ts from 'typescript';
import { addFinding } from './sonar-ts-call-parity.mjs';

const ARRAY_PRODUCING_METHODS = new Set(['map', 'filter', 'split']);
const SHADOW_OR_NON_REF_PARENTS = new Set([
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.EnumMember,
  ts.SyntaxKind.Parameter,
  ts.SyntaxKind.VariableDeclaration,
  ts.SyntaxKind.BindingElement,
  ts.SyntaxKind.FunctionDeclaration,
]);

function isArrayProducingInit(init) {
  if (!init) {
    return false;
  }
  if (ts.isArrayLiteralExpression(init)) {
    return true;
  }
  if (!ts.isCallExpression(init) || !ts.isPropertyAccessExpression(init.expression)) {
    return false;
  }
  const method = init.expression.name.text;
  if (ARRAY_PRODUCING_METHODS.has(method)) {
    return true;
  }
  return (
    method === 'from' &&
    ts.isIdentifier(init.expression.expression) &&
    init.expression.expression.text === 'Array'
  );
}

function collectLocalArrayCandidates(block, sourceFile) {
  const candidates = new Map();
  for (const stmt of block.statements) {
    if (
      !ts.isVariableStatement(stmt) ||
      stmt.declarationList.getFirstToken(sourceFile)?.kind !== ts.SyntaxKind.ConstKeyword
    ) {
      continue;
    }
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && isArrayProducingInit(decl.initializer)) {
        candidates.set(decl.name.text, decl);
      }
    }
  }
  return candidates;
}

function isNonVariableIdentifier(node) {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return true;
  }
  return SHADOW_OR_NON_REF_PARENTS.has(parent.kind) && parent.name === node;
}

function getIncludesCallNode(node) {
  const prop = node.parent;
  if (!prop || !ts.isPropertyAccessExpression(prop) || prop.expression !== node) {
    return null;
  }
  if (prop.name.text !== 'includes') {
    return null;
  }
  const call = prop.parent;
  return call && ts.isCallExpression(call) && call.expression === prop ? call : null;
}

export function collectConstArrayNames(sourceFile) {
  const names = new Set();
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) {
      continue;
    }
    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        /^[A-Z][A-Z0-9_]*$/.test(decl.name.text) &&
        decl.initializer &&
        ts.isArrayLiteralExpression(decl.initializer)
      ) {
        names.add(decl.name.text);
      }
    }
  }
  return names;
}

export function checkLocalArraySetPreference(rel, sourceFile, node, findings) {
  if (!ts.isBlock(node)) {
    return;
  }
  const candidates = collectLocalArrayCandidates(node, sourceFile);
  if (candidates.size === 0) {
    return;
  }
  const stats = new Map();
  const inspect = (current) => {
    if (ts.isIdentifier(current) && candidates.has(current.text)) {
      const decl = candidates.get(current.text);
      if (current !== decl.name && !isNonVariableIdentifier(current)) {
        const entry = stats.get(current.text) ?? {
          includesNodes: [],
          valid: true,
        };
        const includesCall = current.pos >= decl.pos ? getIncludesCallNode(current) : null;
        if (includesCall) {
          entry.includesNodes.push(includesCall);
        } else {
          entry.valid = false;
        }
        stats.set(current.text, entry);
      }
    }
    ts.forEachChild(current, inspect);
  };
  for (const stmt of node.statements) {
    inspect(stmt);
  }
  for (const [name, entry] of stats.entries()) {
    if (entry.valid && entry.includesNodes.length >= 2) {
      addFinding(
        findings,
        'typescript:S7776',
        rel,
        sourceFile,
        entry.includesNodes[0],
        `\`${name}\` should be a \`Set\`, and use \`${name}.has()\` to check existence or non-existence.`,
      );
    }
  }
}

/** `typescript:S7773`: prefere `Number.NaN` ao global `NaN`. */
export function checkNumberNanGlobal(rel, sourceFile, node, findings) {
  if (!ts.isIdentifier(node) || node.text !== 'NaN') {
    return;
  }
  const parent = node.parent;
  const isMemberOfNumber =
    parent &&
    ts.isPropertyAccessExpression(parent) &&
    parent.name === node &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'Number';
  const isDeclarationName =
    parent && SHADOW_OR_NON_REF_PARENTS.has(parent.kind) && parent.name === node;
  if (!isMemberOfNumber && !isDeclarationName) {
    addFinding(
      findings,
      'typescript:S7773',
      rel,
      sourceFile,
      node,
      'Prefer `Number.NaN` over `NaN`.',
    );
  }
}

/** `typescript:S7767`: prefere `Math.trunc` a `| 0` ou `<< 0` (em `Math.imul` a conversão já é implícita). */
function checkBitwiseTruncation(rel, sourceFile, node, findings) {
  if (!ts.isBinaryExpression(node) || !ts.isNumericLiteral(node.right) || node.right.text !== '0') {
    return;
  }
  const op = node.operatorToken.kind;
  if (op === ts.SyntaxKind.BarToken || op === ts.SyntaxKind.LessThanLessThanToken) {
    const operatorLabel = op === ts.SyntaxKind.BarToken ? '| 0' : '<< 0';
    addFinding(
      findings,
      'typescript:S7767',
      rel,
      sourceFile,
      node,
      `Use \`Math.trunc\` instead of \`${operatorLabel}\`.`,
    );
  }
}

function isSquare(node) {
  const inner = ts.isParenthesizedExpression(node) ? node.expression : node;
  if (!ts.isBinaryExpression(inner)) {
    return false;
  }
  const operator = inner.operatorToken.kind;
  if (operator === ts.SyntaxKind.AsteriskAsteriskToken) {
    return ts.isNumericLiteral(inner.right) && inner.right.text === '2';
  }
  return operator === ts.SyntaxKind.AsteriskToken && inner.left.getText() === inner.right.getText();
}

function isSumOfSquares(node) {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) {
    return false;
  }
  return (isSquare(node.left) || isSumOfSquares(node.left)) && isSquare(node.right);
}

/** `typescript:S7769`: prefere `Math.hypot(a, b)` a `Math.sqrt(a * a + b * b)`. */
function checkHypotPreference(rel, sourceFile, node, findings) {
  if (
    ts.isCallExpression(node) &&
    node.expression.getText(sourceFile) === 'Math.sqrt' &&
    node.arguments.length === 1 &&
    isSumOfSquares(node.arguments[0])
  ) {
    addFinding(
      findings,
      'typescript:S7769',
      rel,
      sourceFile,
      node,
      'Prefer `Math.hypot(…)` over `Math.sqrt(…)`.',
    );
  }
}

function hasValidSeparatorGroups(digits, groupLength) {
  const groups = digits.split('_');
  if (groups.length <= 1) {
    return true;
  }
  return groups[0].length <= groupLength && groups.slice(1).every((g) => g.length === groupLength);
}

/** `typescript:S7749`: agrupamento consistente de separadores numéricos (hex 2, decimal 3). */
function checkNumericSeparatorGrouping(rel, sourceFile, node, findings) {
  if (!ts.isNumericLiteral(node)) {
    return;
  }
  const raw = node.getText(sourceFile);
  if (!raw.includes('_')) {
    return;
  }
  let valid = true;
  if (/^0[xX]/.test(raw)) {
    valid = hasValidSeparatorGroups(raw.slice(2), 2);
  } else if (!/^0[bBoO]/.test(raw)) {
    const intPart = raw.split(/[.eE]/)[0];
    valid = hasValidSeparatorGroups(intPart, 3);
  }
  if (!valid) {
    addFinding(
      findings,
      'typescript:S7749',
      rel,
      sourceFile,
      node,
      'Invalid group length in numeric value (use groups of 2 for hex or 3 for decimal, or omit separators).',
    );
  }
}

export function checkMathPreferences(rel, sourceFile, node, findings) {
  checkBitwiseTruncation(rel, sourceFile, node, findings);
  checkHypotPreference(rel, sourceFile, node, findings);
  checkNumericSeparatorGrouping(rel, sourceFile, node, findings);
}

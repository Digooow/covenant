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
        const entry = stats.get(current.text) ?? { includesNodes: [], valid: true };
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

import ts from 'typescript';
import { addFinding } from './sonar-ts-call-parity.mjs';

function isFunctionNodeWithBody(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

/**
 * Detecta `typescript:S1788`: parâmetros com valor padrão antes de parâmetros obrigatórios
 * ou opcionais sem default (exceto rest `...args`).
 */
export function checkDefaultParamOrder(rel, sourceFile, node, findings) {
  if (!isFunctionNodeWithBody(node) || !node.body || node.parameters.length < 2) {
    return;
  }
  const firstDefaultIdx = node.parameters.findIndex((param) => Boolean(param.initializer));
  if (firstDefaultIdx < 0) {
    return;
  }
  const hasTrailingNonDefault = node.parameters
    .slice(firstDefaultIdx + 1)
    .some((param) => !param.initializer && !param.dotDotDotToken);
  if (!hasTrailingNonDefault) {
    return;
  }
  addFinding(
    findings,
    'typescript:S1788',
    rel,
    sourceFile,
    node.parameters[firstDefaultIdx],
    'Move this default parameter last, so callers can omit it instead of passing "undefined".',
  );
}

function readZeroInitIndexName(initializer) {
  if (
    !initializer ||
    !ts.isVariableDeclarationList(initializer) ||
    initializer.declarations.length !== 1
  ) {
    return null;
  }
  const decl = initializer.declarations[0];
  if (!ts.isIdentifier(decl.name) || !decl.initializer || !ts.isNumericLiteral(decl.initializer)) {
    return null;
  }
  return decl.initializer.text === '0' ? decl.name.text : null;
}

function readLengthBoundArray(condition, idxName, sourceFile) {
  if (
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    !ts.isIdentifier(condition.left) ||
    condition.left.text !== idxName ||
    !ts.isPropertyAccessExpression(condition.right) ||
    condition.right.name.text !== 'length'
  ) {
    return null;
  }
  const arrNode = condition.right.expression;
  if (!ts.isIdentifier(arrNode) && !ts.isPropertyAccessExpression(arrNode)) {
    return null;
  }
  return arrNode.getText(sourceFile);
}

function getForLoopArrayTarget(node, sourceFile) {
  if (!ts.isForStatement(node) || !node.condition || !node.incrementor) {
    return null;
  }
  const idxName = readZeroInitIndexName(node.initializer);
  if (!idxName || !isUnitIncrement(node.incrementor, idxName)) {
    return null;
  }
  const arrText = readLengthBoundArray(node.condition, idxName, sourceFile);
  return arrText ? { idxName, arrText } : null;
}

function isUnitIncrement(expr, idxName) {
  if (ts.isPostfixUnaryExpression(expr) || ts.isPrefixUnaryExpression(expr)) {
    return (
      expr.operator === ts.SyntaxKind.PlusPlusToken &&
      ts.isIdentifier(expr.operand) &&
      expr.operand.text === idxName
    );
  }
  return (
    ts.isBinaryExpression(expr) &&
    expr.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken &&
    ts.isIdentifier(expr.left) &&
    expr.left.text === idxName &&
    ts.isNumericLiteral(expr.right) &&
    expr.right.text === '1'
  );
}

const ASSIGN_OPERATORS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
]);

function isMutatedTarget(accessNode) {
  const parent = accessNode.parent;
  if (!parent) {
    return false;
  }
  if (ts.isBinaryExpression(parent) && parent.left === accessNode) {
    return ASSIGN_OPERATORS.has(parent.operatorToken.kind);
  }
  return (
    (ts.isPostfixUnaryExpression(parent) || ts.isPrefixUnaryExpression(parent)) &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken ||
      parent.operator === ts.SyntaxKind.MinusMinusToken)
  );
}

function isReadAccessOfArrayIndex(idNode, arrText, sourceFile) {
  const parent = idNode.parent;
  if (
    !parent ||
    !ts.isElementAccessExpression(parent) ||
    parent.argumentExpression !== idNode ||
    parent.expression.getText(sourceFile) !== arrText
  ) {
    return false;
  }
  return !isMutatedTarget(parent);
}

function isSkippedIdentifierPosition(idNode) {
  const parent = idNode.parent;
  if (!parent) {
    return false;
  }
  return ts.isPropertyAccessExpression(parent) && parent.name === idNode;
}

/**
 * Detecta `typescript:S4138`: laço `for (let i = 0; i < arr.length; i += 1)` em que `i`
 * só é usado para ler `arr[i]`.
 */
export function checkForOfCandidate(rel, sourceFile, node, findings) {
  const target = getForLoopArrayTarget(node, sourceFile);
  if (!target) {
    return;
  }
  const { idxName, arrText } = target;
  let readCount = 0;
  let disqualified = false;
  const inspect = (child) => {
    if (disqualified) {
      return;
    }
    if (ts.isIdentifier(child) && child.text === idxName && !isSkippedIdentifierPosition(child)) {
      if (isReadAccessOfArrayIndex(child, arrText, sourceFile)) {
        readCount += 1;
      } else {
        disqualified = true;
      }
      return;
    }
    ts.forEachChild(child, inspect);
  };
  inspect(node.statement);
  if (!disqualified && readCount > 0) {
    addFinding(
      findings,
      'typescript:S4138',
      rel,
      sourceFile,
      node,
      'Use a "for...of" loop, since the index is only used to read array elements.',
    );
  }
}

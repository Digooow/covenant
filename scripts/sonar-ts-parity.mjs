import ts from 'typescript';
import {
  addFinding,
  checkCallExpressions,
  checkDefaultObjectParams,
  checkTopLevelCatchMjs,
} from './sonar-ts-call-parity.mjs';
import { checkDefaultParamOrder, checkForOfCandidate } from './sonar-ts-flow-parity.mjs';
import { checkModuleImportExportParity } from './sonar-ts-module-parity.mjs';
import {
  checkLocalArraySetPreference,
  checkMathPreferences,
  checkNumberNanGlobal,
  collectConstArrayNames,
} from './sonar-ts-collection-parity.mjs';

const SPEC_FILE_SUFFIXES = ['.spec.ts', '.e2e-spec.ts', '.spec-helper.ts', '.spec.mjs'];
const DISALLOWED_STRING_RAW_PARENT_KINDS = new Set([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.ExternalModuleReference,
  ts.SyntaxKind.LiteralType,
  ts.SyntaxKind.JsxAttribute,
]);
const NAMED_PROPERTY_PARENT_KINDS = new Set([
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.EnumMember,
]);
const ALLOWED_COMPARISON_OPS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanToken,
]);

function getPushTargetName(stmt) {
  if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) {
    return null;
  }
  const callee = stmt.expression.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'push') {
    return null;
  }
  return memberChainText(callee.expression);
}

function memberChainText(expr) {
  if (ts.isIdentifier(expr)) {
    return expr.text;
  }
  if (expr.kind === ts.SyntaxKind.ThisKeyword) {
    return 'this';
  }
  if (!ts.isPropertyAccessExpression(expr)) {
    return null;
  }
  const base = memberChainText(expr.expression);
  return base ? `${base}.${expr.name.text}` : null;
}

function checkConsecutiveArrayPush(rel, sourceFile, node, findings) {
  if (!ts.isBlock(node)) {
    return;
  }
  let prevTarget = null;
  for (const stmt of node.statements) {
    const target = getPushTargetName(stmt);
    if (target && target === prevTarget) {
      addFinding(
        findings,
        'javascript:S7778',
        rel,
        sourceFile,
        stmt,
        `Merge consecutive ${target}.push() calls into one call.`,
      );
    }
    prevTarget = target;
  }
}

function isSpecFile(rel) {
  return SPEC_FILE_SUFFIXES.some((suffix) => rel.endsWith(suffix));
}

function isDisallowedStringRawParent(node) {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  if (DISALLOWED_STRING_RAW_PARENT_KINDS.has(parent.kind)) {
    return true;
  }
  if (ts.isBindingElement(parent)) {
    return parent.propertyName === node;
  }
  return NAMED_PROPERTY_PARENT_KINDS.has(parent.kind) && parent.name === node;
}

function inspectStringRawSegment(raw, text, checkTemplateCollisions = false) {
  if (text.endsWith('\\')) {
    return 'blocked';
  }
  if (checkTemplateCollisions && (text.includes('`') || text.includes('${'))) {
    return 'blocked';
  }
  let hasEscapedBackslash = false;
  let i = 0;
  while (i < raw.length) {
    if (raw[i] !== '\\') {
      i += 1;
      continue;
    }
    if (raw[i + 1] !== '\\') {
      return 'blocked';
    }
    hasEscapedBackslash = true;
    i += 2;
  }
  return hasEscapedBackslash ? 'prefer-raw' : 'clean';
}

function shouldPreferStringRaw(sourceFile, node) {
  if (!node.parent || isDisallowedStringRawParent(node)) {
    return false;
  }
  if (ts.isTaggedTemplateExpression(node.parent) && node.parent.template === node) {
    return false;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const raw = node.getText(sourceFile).slice(1, -1);
    return inspectStringRawSegment(raw, node.text, ts.isStringLiteral(node)) === 'prefer-raw';
  }
  if (!ts.isTemplateExpression(node)) {
    return false;
  }
  const segments = [
    { raw: node.head.getText(sourceFile).slice(1, -2), text: node.head.text },
    ...node.templateSpans.map((span) => ({
      raw: span.literal.getText(sourceFile).slice(1, ts.isTemplateMiddle(span.literal) ? -2 : -1),
      text: span.literal.text,
    })),
  ];
  const states = new Set(segments.map((seg) => inspectStringRawSegment(seg.raw, seg.text)));
  return !states.has('blocked') && states.has('prefer-raw');
}

function checkForOfAndElementAccess(rel, sourceFile, node, findings) {
  if (ts.isForOfStatement(node)) {
    const expr = node.expression;
    const isSpreadArray =
      ts.isArrayLiteralExpression(expr) && expr.elements.some((el) => ts.isSpreadElement(el));
    const isArrayFrom =
      ts.isCallExpression(expr) && expr.expression.getText(sourceFile) === 'Array.from';
    if (isSpreadArray || isArrayFrom) {
      addFinding(
        findings,
        'typescript:S7747',
        rel,
        sourceFile,
        node,
        'Avoid copying iterable inside for...of; iterate directly or use reverse index loop.',
      );
    }
  }

  if (ts.isElementAccessExpression(node) && ts.isBinaryExpression(node.argumentExpression)) {
    const bin = node.argumentExpression;
    if (
      bin.operatorToken.kind === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(bin.right) &&
      ts.isPropertyAccessExpression(bin.left) &&
      bin.left.name.text === 'length' &&
      bin.left.expression.getText(sourceFile) === node.expression.getText(sourceFile)
    ) {
      addFinding(
        findings,
        'typescript:S7755',
        rel,
        sourceFile,
        node,
        'Prefer `.at(-n)` over `[array.length - n]`.',
      );
    }
  }
}

function checkOptionalChainIf(rel, sourceFile, node, findings) {
  if (
    !ts.isIfStatement(node) ||
    !ts.isBinaryExpression(node.expression) ||
    node.expression.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken ||
    !ts.isIdentifier(node.expression.left)
  ) {
    return;
  }
  const guardName = node.expression.left.text;
  const right = node.expression.right;
  if (ts.isBinaryExpression(right) && !ALLOWED_COMPARISON_OPS.has(right.operatorToken.kind)) {
    return;
  }
  const comparedLeft = ts.isBinaryExpression(right) ? right.left : right;
  const rootExpr = ts.isCallExpression(comparedLeft) ? comparedLeft.expression : comparedLeft;
  if (
    ts.isPropertyAccessExpression(rootExpr) &&
    rootExpr.getText(sourceFile).startsWith(`${guardName}.`)
  ) {
    addFinding(
      findings,
      'typescript:S6582',
      rel,
      sourceFile,
      node,
      `Prefer optional chaining ("${guardName}?....") instead of "${guardName} && ${guardName}...".`,
    );
  }
}

function isSimpleComparable(node) {
  return (
    ts.isIdentifier(node) ||
    ts.isPropertyAccessExpression(node) ||
    ts.isNumericLiteral(node) ||
    (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))
  );
}

const GREATER_OPS = new Set([ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken]);
const LESS_OPS = new Set([ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken]);

function checkMinMaxTernary(rel, sourceFile, node, findings) {
  if (!ts.isConditionalExpression(node) || !ts.isBinaryExpression(node.condition)) {
    return;
  }
  const { left, right, operatorToken } = node.condition;
  const isGreater = GREATER_OPS.has(operatorToken.kind);
  const isLess = LESS_OPS.has(operatorToken.kind);
  if ((!isGreater && !isLess) || !isSimpleComparable(left) || !isSimpleComparable(right)) {
    return;
  }
  const [lText, rText] = [left.getText(sourceFile), right.getText(sourceFile)];
  const [tText, fText] = [node.whenTrue.getText(sourceFile), node.whenFalse.getText(sourceFile)];
  const sameOrder = lText === tText && rText === fText;
  if (!sameOrder && !(lText === fText && rText === tText)) {
    return;
  }
  const fn = isGreater === sameOrder ? 'Math.max' : 'Math.min';
  addFinding(
    findings,
    'typescript:S7766',
    rel,
    sourceFile,
    node,
    `Prefer ${fn}(${lText}, ${rText}) instead of ternary expression.`,
  );
}

function checkBrowserGlobalUsage(rel, sourceFile, node, findings) {
  if (!ts.isIdentifier(node) || (node.text !== 'window' && node.text !== 'navigator')) return;
  const isProp = ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node;
  if (isProp || ts.isTypeOfExpression(node.parent)) {
    addFinding(
      findings,
      'typescript:S7764',
      rel,
      sourceFile,
      node,
      'Prefer globalThis instead of window or navigator globals.',
    );
  }
}

function checkTernaryStringsAndGlobals(rel, sourceFile, node, findings) {
  checkOptionalChainIf(rel, sourceFile, node, findings);
  checkMinMaxTernary(rel, sourceFile, node, findings);
  if (shouldPreferStringRaw(sourceFile, node)) {
    addFinding(
      findings,
      'typescript:S7780',
      rel,
      sourceFile,
      node,
      'Prefer String.raw to avoid escaping backslashes.',
    );
  }
  checkBrowserGlobalUsage(rel, sourceFile, node, findings);
  checkNumberNanGlobal(rel, sourceFile, node, findings);
  checkMathPreferences(rel, sourceFile, node, findings);
}

export function checkTypeScriptParity(rel, content) {
  const kind = rel.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sourceFile = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, kind);
  const findings = [];
  checkModuleImportExportParity(rel, sourceFile, findings);
  if (isSpecFile(rel)) return findings;

  checkTopLevelCatchMjs(rel, sourceFile, findings);
  const constArrayNames = collectConstArrayNames(sourceFile);
  const visit = (node) => {
    checkForOfAndElementAccess(rel, sourceFile, node, findings);
    checkCallExpressions(rel, sourceFile, node, constArrayNames, findings);
    checkTernaryStringsAndGlobals(rel, sourceFile, node, findings);
    checkDefaultObjectParams(rel, sourceFile, node, findings);
    checkDefaultParamOrder(rel, sourceFile, node, findings);
    checkForOfCandidate(rel, sourceFile, node, findings);
    checkConsecutiveArrayPush(rel, sourceFile, node, findings);
    checkLocalArraySetPreference(rel, sourceFile, node, findings);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

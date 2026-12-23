import ts from 'typescript';

const ARRAY_CALLBACK_METHODS = new Set([
  'map',
  'filter',
  'flatMap',
  'forEach',
  'some',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'reduce',
  'reduceRight',
]);
const COERCION_FUNCTIONS = new Set(['String', 'Number', 'BigInt', 'Boolean', 'Symbol']);
const IDENTITY_PREDICATE_METHODS = new Set([
  'filter',
  'some',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
]);
const REGEX_ESCAPED_CLASSES = new Set('dDsSwWbBpPk0123456789');
const REGEX_META_CHARS = new Set(['.', '*', '+', '?', '^', '$', '[', ']', '(', ')', '|']);

export function addFinding(findings, rule, rel, sourceFile, node, message) {
  const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  findings.push({ rule, file: rel, line, message });
}

function hasRegexMetaChar(pattern) {
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '\\') {
      const next = pattern[i + 1] ?? '';
      if (REGEX_ESCAPED_CLASSES.has(next)) {
        return true;
      }
      i += 2;
      continue;
    }
    if (REGEX_META_CHARS.has(ch)) {
      return true;
    }
    i += 1;
  }
  return false;
}

function unwrapSingleBodyExpr(body) {
  if (!ts.isBlock(body)) {
    return body;
  }
  if (body.statements.length === 1 && ts.isReturnStatement(body.statements[0])) {
    return body.statements[0].expression ?? null;
  }
  return null;
}

export function getCalleeMethodInfo(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return null;
  }
  return { method: node.expression.name.text, arg: node.arguments[0] };
}

function isCoercionWrapper(bodyExpr, param) {
  if (!ts.isCallExpression(bodyExpr) || !ts.isIdentifier(bodyExpr.expression)) {
    return null;
  }
  const fnName = bodyExpr.expression.text;
  if (!COERCION_FUNCTIONS.has(fnName) || bodyExpr.arguments.length !== 1) {
    return null;
  }
  const arg = bodyExpr.arguments[0];
  return ts.isIdentifier(arg) && arg.text === param ? fnName : null;
}

function checkSomeEquality(rel, sourceFile, node, param, bodyExpr, findings) {
  const op = ts.isBinaryExpression(bodyExpr) ? bodyExpr.operatorToken.kind : null;
  if (op !== ts.SyntaxKind.EqualsEqualsEqualsToken && op !== ts.SyntaxKind.EqualsEqualsToken) {
    return;
  }
  const leftText = bodyExpr.left.getText(sourceFile);
  const rightText = bodyExpr.right.getText(sourceFile);
  if (leftText !== param && rightText !== param) {
    return;
  }
  const other = leftText === param ? bodyExpr.right : bodyExpr.left;
  const otherText = other.getText(sourceFile);
  const tokens = otherText.split(/[^a-zA-Z0-9_$]+/);
  if (!/[&|?:,]/.test(otherText) && !tokens.includes(param)) {
    addFinding(
      findings,
      'typescript:S7765',
      rel,
      sourceFile,
      node,
      `Use .includes(${otherText}) instead of .some() when checking value existence.`,
    );
  }
}

function extractSingleParamLambda(fnArg) {
  if (!fnArg || (!ts.isArrowFunction(fnArg) && !ts.isFunctionExpression(fnArg))) {
    return null;
  }
  const hasAsync = fnArg.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
  if (
    hasAsync ||
    (fnArg.type && ts.isTypePredicateNode(fnArg.type)) ||
    fnArg.parameters.length !== 1
  ) {
    return null;
  }
  const paramNode = fnArg.parameters[0].name;
  const bodyExpr = ts.isIdentifier(paramNode) ? unwrapSingleBodyExpr(fnArg.body) : null;
  return bodyExpr ? { param: paramNode.text, bodyExpr } : null;
}

function checkCallbackCoercionAndSome(rel, sourceFile, node, callInfo, findings) {
  const lambda = extractSingleParamLambda(callInfo.arg);
  if (!lambda) {
    return;
  }
  const { param, bodyExpr } = lambda;
  const coercionFn = isCoercionWrapper(bodyExpr, param);
  if (coercionFn) {
    addFinding(
      findings,
      'typescript:S7770',
      rel,
      sourceFile,
      callInfo.arg,
      `arrow function is equivalent to \`${coercionFn}\`. Use \`${coercionFn}\` directly.`,
    );
    return;
  }
  if (
    IDENTITY_PREDICATE_METHODS.has(callInfo.method) &&
    ts.isIdentifier(bodyExpr) &&
    bodyExpr.text === param
  ) {
    addFinding(
      findings,
      'typescript:S7770',
      rel,
      sourceFile,
      callInfo.arg,
      'arrow function is equivalent to `Boolean`. Use `Boolean` directly.',
    );
    return;
  }
  if (callInfo.method === 'some') {
    checkSomeEquality(rel, sourceFile, node, param, bodyExpr, findings);
  }
}

function checkMethodCallRules(rel, sourceFile, node, callInfo, constArrayNames, findings) {
  const { method, arg } = callInfo;
  if (method === 'charCodeAt') {
    addFinding(
      findings,
      'typescript:S7758',
      rel,
      sourceFile,
      node,
      'Prefer String#codePointAt() over String#charCodeAt().',
    );
    return;
  }
  if (
    ARRAY_CALLBACK_METHODS.has(method) &&
    arg &&
    ts.isIdentifier(arg) &&
    /^[a-z_$]/.test(arg.text)
  ) {
    addFinding(
      findings,
      'typescript:S7727',
      rel,
      sourceFile,
      node,
      `Wrap function "${arg.text}" in an arrow callback instead of passing it directly.`,
    );
    return;
  }
  if (
    method === 'includes' &&
    ts.isIdentifier(node.expression.expression) &&
    constArrayNames.has(node.expression.expression.text)
  ) {
    const name = node.expression.expression.text;
    addFinding(
      findings,
      'typescript:S7776',
      rel,
      sourceFile,
      node,
      `\`${name}\` should be a \`Set\`, and use \`${name}.has()\` to check existence or non-existence.`,
    );
    return;
  }
  if (method === 'replace' && arg && ts.isRegularExpressionLiteral(arg)) {
    const slashEnd = arg.text.lastIndexOf('/');
    const pattern = arg.text.slice(1, slashEnd);
    const flags = arg.text.slice(slashEnd + 1);
    if (flags.includes('g') && !hasRegexMetaChar(pattern)) {
      addFinding(
        findings,
        'typescript:S7781',
        rel,
        sourceFile,
        node,
        'Use String#replaceAll() instead of a global literal regex.',
      );
    }
  }
}

function checkInputAliasBindings(rel, sourceFile, node, findings) {
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'input'
  ) {
    const opts = node.arguments[1];
    const hasAlias =
      opts &&
      ts.isObjectLiteralExpression(opts) &&
      opts.properties.some(
        (prop) => ts.isPropertyAssignment(prop) && prop.name.getText(sourceFile) === 'alias',
      );
    if (hasAlias) {
      addFinding(
        findings,
        'typescript:S7649',
        rel,
        sourceFile,
        node,
        'Input bindings should not be aliased.',
      );
    }
  }
  if (ts.isDecorator(node) && ts.isCallExpression(node.expression)) {
    const dec = node.expression;
    if (
      ts.isIdentifier(dec.expression) &&
      dec.expression.text === 'Input' &&
      dec.arguments.length > 0
    ) {
      addFinding(
        findings,
        'typescript:S7649',
        rel,
        sourceFile,
        node,
        'Input bindings should not be aliased.',
      );
    }
  }
}

export function checkDefaultObjectParams(rel, sourceFile, node, findings) {
  if (
    !ts.isParameter(node) ||
    !node.initializer ||
    !ts.isObjectLiteralExpression(node.initializer) ||
    node.initializer.properties.length === 0
  ) {
    return;
  }
  addFinding(
    findings,
    'javascript:S7737',
    rel,
    sourceFile,
    node.initializer,
    'Move non-empty object literal default parameter into a module constant.',
  );
}

export function checkTopLevelCatchMjs(rel, sourceFile, findings) {
  if (!rel.endsWith('.mjs')) {
    return;
  }
  for (const stmt of sourceFile.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) {
      continue;
    }
    const expr = stmt.expression.expression;
    if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'catch') {
      addFinding(
        findings,
        'javascript:S7785',
        rel,
        sourceFile,
        stmt,
        'Prefer top-level await with try/catch instead of a promise catch chain in ESM modules.',
      );
    }
  }
}

export function checkCallExpressions(rel, sourceFile, node, constArrayNames, findings) {
  const callInfo = getCalleeMethodInfo(node);
  if (callInfo) {
    checkMethodCallRules(rel, sourceFile, node, callInfo, constArrayNames, findings);
    checkCallbackCoercionAndSome(rel, sourceFile, node, callInfo, findings);
  }
  checkInputAliasBindings(rel, sourceFile, node, findings);
}

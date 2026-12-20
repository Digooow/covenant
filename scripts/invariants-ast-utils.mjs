import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export function parseTsSource(fileName, source) {
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

export function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
}

function isNamedCallable(node, name) {
  const isMethod =
    ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name;
  const isFn = ts.isFunctionDeclaration(node) && node.name?.text === name;
  return (isMethod || isFn) && Boolean(node.body);
}

export function findCallableBody(sourceFile, name) {
  let found = null;
  walkAst(sourceFile, (node) => {
    if (!found && isNamedCallable(node, name)) {
      found = node.body;
    }
  });
  return found;
}

export function isCallTo(node, methodName) {
  if (!ts.isCallExpression(node)) {
    return false;
  }
  const callee = node.expression;
  if (ts.isIdentifier(callee)) {
    return callee.text === methodName;
  }
  return ts.isPropertyAccessExpression(callee) && callee.name.text === methodName;
}

export function firstNodePos(root, predicate) {
  let minPos = -1;
  walkAst(root, (node) => {
    if (predicate(node) && (minPos === -1 || node.getStart() < minPos)) {
      minPos = node.getStart();
    }
  });
  return minPos;
}

export function hasAnyNode(root, predicate) {
  return firstNodePos(root, predicate) !== -1;
}

function isProdBackendTsFile(name) {
  return name.endsWith('.ts') && !name.endsWith('.spec.ts') && !name.endsWith('.e2e-spec.ts');
}

function visitBackendDir(repoRoot, dirPath, out) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'testing' && entry.name !== 'node_modules') {
        visitBackendDir(repoRoot, fullPath, out);
      }
      continue;
    }
    if (isProdBackendTsFile(entry.name)) {
      out.push({ fullPath, rel: path.relative(repoRoot, fullPath).replaceAll('\\', '/') });
    }
  }
}

export function collectBackendProdTsFiles(repoRoot) {
  const baseDir = path.join(repoRoot, 'apps', 'api', 'src');
  if (!fs.existsSync(baseDir)) {
    return [];
  }
  const files = [];
  visitBackendDir(repoRoot, baseDir, files);
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

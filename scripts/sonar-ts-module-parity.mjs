import ts from 'typescript';
import { addFinding } from './sonar-ts-call-parity.mjs';

function collectImportsAndDuplicates(rel, sourceFile, findings) {
  const seenModules = new Set();
  const importedNames = new Set();

  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) {
      continue;
    }
    const mod = stmt.moduleSpecifier.text;
    if (seenModules.has(mod)) {
      addFinding(
        findings,
        'typescript:S3863',
        rel,
        sourceFile,
        stmt,
        `Merge duplicate imports from "${mod}".`,
      );
    }
    seenModules.add(mod);

    const clause = stmt.importClause;
    if (!clause) {
      continue;
    }
    if (clause.name) {
      importedNames.add(clause.name.text);
    }
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const spec of clause.namedBindings.elements) {
        importedNames.add(spec.name.text);
      }
    }
  }
  return importedNames;
}

function collectLocallyReferencedNames(sourceFile) {
  const used = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      used.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) {
      visit(stmt);
    }
  }
  return used;
}

function checkReexports(rel, sourceFile, importedNames, findings) {
  let locallyUsed = null;
  for (const stmt of sourceFile.statements) {
    if (!ts.isExportDeclaration(stmt) || stmt.moduleSpecifier || !stmt.exportClause) {
      continue;
    }
    if (!ts.isNamedExports(stmt.exportClause)) {
      continue;
    }
    locallyUsed ??= collectLocallyReferencedNames(sourceFile);
    for (const spec of stmt.exportClause.elements) {
      const localName = (spec.propertyName ?? spec.name).text;
      if (importedNames.has(localName) && !locallyUsed.has(localName)) {
        addFinding(
          findings,
          'typescript:S7763',
          rel,
          sourceFile,
          stmt,
          `Use "export ... from '...'" to re-export "${localName}".`,
        );
      }
    }
  }
}

function extractSingleReturnedThisProp(member) {
  const stmts = member.body?.statements;
  if (!stmts || stmts.length !== 1) {
    return null;
  }
  const stmt = stmts[0];
  if (!ts.isReturnStatement(stmt) || !stmt.expression) {
    return null;
  }
  const expr = stmt.expression;
  if (ts.isPropertyAccessExpression(expr) && expr.expression.kind === ts.SyntaxKind.ThisKeyword) {
    return expr.name.text;
  }
  return null;
}

function resolveGetterTargetProp(member) {
  if (ts.isGetAccessorDeclaration(member) && ts.isIdentifier(member.name)) {
    return member.name.text;
  }
  if (
    !ts.isMethodDeclaration(member) ||
    member.parameters.length > 0 ||
    !ts.isIdentifier(member.name)
  ) {
    return null;
  }
  const match = /^get([A-Z]\w*)$/.exec(member.name.text);
  return match ? `${match[1][0].toLowerCase()}${match[1].slice(1)}` : null;
}

function checkClassGetterMismatch(rel, sourceFile, classNode, findings) {
  const fields = new Set();
  for (const member of classNode.members) {
    if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
      fields.add(member.name.text);
    }
  }
  for (const member of classNode.members) {
    const expected = resolveGetterTargetProp(member);
    if (!expected || !fields.has(expected)) {
      continue;
    }
    const actual = extractSingleReturnedThisProp(member);
    if (actual && actual !== expected) {
      addFinding(
        findings,
        'typescript:S4275',
        rel,
        sourceFile,
        member,
        `Refactor "${member.name.getText(sourceFile)}" so it refers to "${expected}" instead of "${actual}" (or rename field "${expected}").`,
      );
    }
  }
}

function checkGetterFieldMismatch(rel, sourceFile, findings) {
  const visit = (node) => {
    if (ts.isClassLike(node)) {
      checkClassGetterMismatch(rel, sourceFile, node, findings);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

export function checkModuleImportExportParity(rel, sourceFile, findings) {
  const importedNames = collectImportsAndDuplicates(rel, sourceFile, findings);
  checkReexports(rel, sourceFile, importedNames, findings);
  checkGetterFieldMismatch(rel, sourceFile, findings);
}

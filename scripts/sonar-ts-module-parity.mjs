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

export function checkModuleImportExportParity(rel, sourceFile, findings) {
  const importedNames = collectImportsAndDuplicates(rel, sourceFile, findings);
  checkReexports(rel, sourceFile, importedNames, findings);
}

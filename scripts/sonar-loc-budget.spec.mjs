import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isCpdExcluded } from './sonar-cpd-parity.mjs';
import {
  SONAR_FREE_PLAN_LOC_LIMIT,
  SONAR_LOC_BUDGET,
  countCodeLines,
  estimateSonarLinesOfCode,
  isCountedMainFile,
  parseSonarScope,
} from './sonar-loc-budget.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('Orçamento de LOC do SonarCloud Free (limite de 50k em repo privado)', () => {
  assert.equal(isCpdExcluded('apps/web/src/app/deep/nested/file.json', ['**/*.json']), true);
  assert.equal(isCpdExcluded('apps/web/src/app/x.component.scss', ['**/*.scss']), true);
  assert.equal(isCpdExcluded('apps/web/src/app/x.component.ts', ['**/*.scss']), false);
  assert.equal(isCpdExcluded('apps/web/public/assets/game/m.json', ['apps/web/public/**']), true);

  const scope = parseSonarScope(
    'sonar.sources=apps\nsonar.exclusions=**/*.json\nsonar.test.inclusions=apps/web/e2e/**/*.ts',
  );
  assert.equal(isCountedMainFile('apps/web/src/main.ts', scope), true);
  assert.equal(isCountedMainFile('apps/web/package.json', scope), false);
  assert.equal(isCountedMainFile('apps/web/e2e/journey.e2e.ts', scope), false);
  assert.equal(isCountedMainFile('docs/README.md', scope), false);

  const cStyle = { open: '/*', close: '*/', line: '//' };
  assert.equal(countCodeLines('// c\n/*\n block\n*/\nconst a = 1;\n\nconst b = 2;', cStyle), 2);

  const sonarProps = fs.readFileSync(path.join(REPO_ROOT, '.sonarcloud.properties'), 'utf8');
  for (const pattern of [/\*\*\/\*\.json/, /apps\/web\/public\/\*\*/, /\*\*\/\*\.scss/]) {
    assert.match(sonarProps, pattern);
  }
  assert.ok(SONAR_LOC_BUDGET < SONAR_FREE_PLAN_LOC_LIMIT);
  const { total } = estimateSonarLinesOfCode(REPO_ROOT);
  assert.ok(
    total <= SONAR_LOC_BUDGET,
    `SonarCloud Free: ${total} linhas estimadas passam do orçamento ${SONAR_LOC_BUDGET}.`,
  );
});

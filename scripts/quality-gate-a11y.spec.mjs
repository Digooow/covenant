import assert from 'node:assert/strict';
import test from 'node:test';
import { checkHtmlParity } from './sonar-parity-rules.mjs';

const HTML_FILE = 'apps/web/src/a.html';

function rulesOf(html) {
  return checkHtmlParity(HTML_FILE, html).map((finding) => finding.rule);
}

test('PR 47: canvas com aria-hidden dentro de botão vira Web:S6825', () => {
  assert.ok(
    rulesOf(
      '<button type="button" aria-label="Abrir mapa"><canvas aria-hidden="true"></canvas></button>',
    ).includes('Web:S6825'),
  );
  assert.deepEqual(rulesOf('<canvas aria-hidden="true"></canvas>'), []);
});

test('PR 47: texto visível com filhos e blocos Angular entra no Web:S7927', () => {
  assert.ok(
    rulesOf(
      '<button type="button" aria-label="Clique no mapa">\n  @if (ok) {<span class="pin"></span>}\n  <span aria-hidden="true">N</span>\n</button>',
    ).includes('Web:S7927'),
  );
  assert.deepEqual(
    rulesOf(
      '<button type="button" aria-label="Configurações do sistema"><img alt="" aria-hidden="true" /><span>Configurações</span><span aria-hidden="true">▾</span></button>',
    ),
    [],
  );
});

test('PR 47: filho com title dentro de botão com aria-label vira Web:S7927', () => {
  assert.ok(
    rulesOf(
      '<button type="button" aria-label="Clique no mapa"><span [title]="pin.label"></span></button>',
    ).includes('Web:S7927'),
  );
  assert.deepEqual(
    rulesOf('<button type="button" title="Mapa" aria-label="Mapa"><span></span></button>'),
    [],
  );
});

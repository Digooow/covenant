/** Conjuntos usados pelas regras de chamada do Sonar em `sonar-ts-call-parity.mjs`. */
export const ARRAY_CALLBACK_METHODS = new Set([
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
export const COERCION_FUNCTIONS = new Set(['String', 'Number', 'BigInt', 'Boolean', 'Symbol']);
export const IDENTITY_PREDICATE_METHODS = new Set([
  'filter',
  'some',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
]);
export const REGEX_ESCAPED_CLASSES = new Set('dDsSwWbBpPk0123456789');
export const REGEX_META_CHARS = new Set(['.', '*', '+', '?', '^', '$', '[', ']', '(', ')', '|']);

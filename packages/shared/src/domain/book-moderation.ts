export type TextSafetyViolationCode =
  'control_chars' | 'markup_injection' | 'excessive_links' | 'character_flood';

export type TextSafetyResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: TextSafetyViolationCode;
      readonly message: string;
    };

export const BOOK_MAX_EXTERNAL_LINKS = 3;
export const BOOK_MAX_REPEATED_CHAR_RUN = 40;

const FORBIDDEN_MARKUP_MARKERS: readonly string[] = [
  '<script',
  '</script',
  '<iframe',
  'javascript:',
  'onerror=',
  'onload=',
  'onclick=',
];

function hasForbiddenBidiOrZeroWidth(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const isZeroWidthOrMark = code >= 0x200b && code <= 0x200f;
    const isBidiEmbedding = code >= 0x202a && code <= 0x202e;
    const isBidiIsolate = code >= 0x2066 && code <= 0x2069;
    if (isZeroWidthOrMark || isBidiEmbedding || isBidiIsolate) {
      return true;
    }
  }
  return false;
}

function countHttpLinks(lowerText: string): number {
  let count = 0;
  for (const scheme of ['https://', 'http://']) {
    let cursor = lowerText.indexOf(scheme);
    while (cursor !== -1) {
      count += 1;
      if (count > BOOK_MAX_EXTERNAL_LINKS) {
        return count;
      }
      cursor = lowerText.indexOf(scheme, cursor + scheme.length);
    }
  }
  return count;
}

function hasRepeatedCharacterFlood(text: string): boolean {
  let previous = '';
  let run = 0;
  for (const char of text) {
    if (char.trim().length === 0) {
      previous = '';
      run = 0;
      continue;
    }
    if (char === previous) {
      run += 1;
      if (run >= BOOK_MAX_REPEATED_CHAR_RUN) {
        return true;
      }
      continue;
    }
    previous = char;
    run = 1;
  }
  return false;
}

/**
 * Triagem síncrona e linear para textos enviados por jogadores (livros e futuros comentários).
 * Bloqueia injeção de marcação, caracteres invisíveis de manipulação, excesso de links e spam repetitivo.
 */
export function screenTextForSafety(raw: string): TextSafetyResult {
  if (hasForbiddenBidiOrZeroWidth(raw)) {
    return {
      ok: false,
      code: 'control_chars',
      message: 'O texto contém caracteres invisíveis ou de controle não permitidos.',
    };
  }
  const lower = raw.toLowerCase();
  if (FORBIDDEN_MARKUP_MARKERS.some((marker) => lower.includes(marker))) {
    return {
      ok: false,
      code: 'markup_injection',
      message: 'O texto contém marcação ou script não permitido.',
    };
  }
  if (countHttpLinks(lower) > BOOK_MAX_EXTERNAL_LINKS) {
    return {
      ok: false,
      code: 'excessive_links',
      message: `Evite excesso de links externos (máximo de ${BOOK_MAX_EXTERNAL_LINKS} por texto).`,
    };
  }
  if (hasRepeatedCharacterFlood(raw)) {
    return {
      ok: false,
      code: 'character_flood',
      message: 'Evite longas repetições do mesmo caractere.',
    };
  }
  return { ok: true };
}

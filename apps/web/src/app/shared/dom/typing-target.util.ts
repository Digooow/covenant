const TYPING_TAG_NAMES: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Verdadeiro quando a tecla foi digitada num campo de texto: atalhos de jogo não agem. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || TYPING_TAG_NAMES.has(target.tagName);
}

import { lineNumberAt } from './secrets-parity-checks.mjs';

const NATIVE_ROLE_REPLACEMENTS = new Set([
  'region',
  'meter',
  'progressbar',
  'group',
  'img',
  'button',
  'link',
  'navigation',
  'main',
  'banner',
  'contentinfo',
  'list',
  'listitem',
  'heading',
  'article',
  'complementary',
  'form',
  'search',
  'status',
]);
const NON_INTERACTIVE_CLICK_TAGS = new Set([
  'div',
  'span',
  'section',
  'article',
  'p',
  'li',
  'img',
  'header',
  'footer',
]);
const FOCUSABLE_NATIVE_TAGS = new Set(['button', 'a', 'input', 'select', 'textarea']);
const ANGULAR_BLOCK_REGEX = /@(?:if|else|for|empty|switch|case|default|defer)\b[^{]*\{|\}/g;
const NON_TOGGLE_TAGS = new Set(['a', 'div', 'span', 'li', 'p', 'section', 'article']);
const HEADING_ARIA_TEXT_REGEX =
  /(?:\baria-label|\baria-labelledby|\[attr\.aria-label\]|\[attr\.aria-labelledby\]|\[innerText\]|\[textContent\]|\[innerHTML\])\s*=/;

function checkRoleReplacements(rel, content, findings) {
  const roleRegex = /(?<!\[attr\.)\brole\s*=\s*["']([a-z-]+)["']/g;
  for (const m of content.matchAll(roleRegex)) {
    const roleName = m[1] ?? '';
    if (NATIVE_ROLE_REPLACEMENTS.has(roleName)) {
      findings.push({
        rule: 'Web:S6819',
        file: rel,
        line: lineNumberAt(content, m.index ?? 0),
        message: `Use native HTML element instead of role="${roleName}".`,
      });
    }
  }
}

function checkNonInteractiveClick(tag, attrs, rel, line, findings) {
  if (
    NON_INTERACTIVE_CLICK_TAGS.has(tag) &&
    /\(click\)\s*=/.test(attrs) &&
    !/\(click\)\s*=\s*["']\$event\.stopPropagation\(\)["']/.test(attrs) &&
    !/\(key(?:down|up)\b/.test(attrs)
  ) {
    findings.push({
      rule: 'Web:S1082',
      file: rel,
      line,
      message: `Non-native clickable <${tag}> needs keyboard handler or <button>.`,
    });
  }
}

function checkFocusAndRoleAttrs(tag, attrs, rel, line, findings) {
  const hasTabIndexZero = /\btabindex\s*=\s*["']0["']/.test(attrs);
  if (
    (FOCUSABLE_NATIVE_TAGS.has(tag) || hasTabIndexZero) &&
    /\baria-hidden\s*=\s*["']true["']/.test(attrs)
  ) {
    findings.push({
      rule: 'Web:S6825',
      file: rel,
      line,
      message: `aria-hidden="true" must not be set on focusable <${tag}>.`,
    });
  }

  const isInteractiveTarget =
    FOCUSABLE_NATIVE_TAGS.has(tag) || (tag === 'canvas' && hasTabIndexZero);
  const badRole = /\brole\s*=\s*["'](presentation|none|img|region|article|document|note)["']/.exec(
    attrs,
  );
  if (isInteractiveTarget && badRole) {
    findings.push({
      rule: 'Web:S6843',
      file: rel,
      line,
      message: `Interactive <${tag}> must not have non-interactive role="${badRole[1]}".`,
    });
  }
}

function checkToggleAndSelectAttrs(tag, attrs, rel, line, findings) {
  if (
    NON_TOGGLE_TAGS.has(tag) &&
    /\baria-pressed\s*=|\[attr\.aria-pressed\]\s*=/.test(attrs) &&
    !/\brole\s*=\s*["']button["']/.test(attrs)
  ) {
    findings.push({
      rule: 'Web:S6842',
      file: rel,
      line,
      message: `<${tag}> must not use aria-pressed without role="button"; use aria-current or <button>.`,
    });
  }

  if (tag === 'select' && /\baria-label\s*=/.test(attrs)) {
    findings.push({
      rule: 'Web:S7927',
      file: rel,
      line,
      message:
        'Avoid aria-label directly on <select>; associate a <label for="..."> (or .sr-only-static) instead.',
    });
  }
}

function checkOpenTagRules(rel, content, findings) {
  const tagRegex = /<([a-zA-Z][\w-]*)\b([^>]*)>/gs;
  for (const m of content.matchAll(tagRegex)) {
    const tag = (m[1] ?? '').toLowerCase();
    const attrs = m[2] ?? '';
    const line = lineNumberAt(content, m.index ?? 0);
    checkNonInteractiveClick(tag, attrs, rel, line, findings);
    checkFocusAndRoleAttrs(tag, attrs, rel, line, findings);
    checkToggleAndSelectAttrs(tag, attrs, rel, line, findings);
  }
}

function findElementBody(content, lowerContent, match, closeTag) {
  const start = (match.index ?? 0) + match[0].length;
  const end = lowerContent.indexOf(closeTag, start);
  return end === -1 ? '' : content.slice(start, end);
}

function checkLabelElements(rel, content, lowerContent, findings) {
  for (const m of content.matchAll(/<label\b([^>]*)>/gs)) {
    const attrs = m[1] ?? '';
    const body = findElementBody(content, lowerContent, m, '</label>');
    const line = lineNumberAt(content, m.index ?? 0);
    const controls = body.match(/<(?:input|select|textarea|button)\b/gi) ?? [];
    if (controls.length > 1) {
      findings.push({
        rule: 'Web:S6853',
        file: rel,
        line,
        message: `<label> wraps ${controls.length} controls; associate at most 1 form control.`,
      });
    } else if (controls.length === 0 && !/(?:^|\s)(?:for|\[for\]|\[attr\.for\])\s*=/.test(attrs)) {
      findings.push({
        rule: 'Web:S6853',
        file: rel,
        line,
        message: '<label> must have a "for" attribute or wrap a form control.',
      });
    }
  }
}

function wordsOf(text) {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
}

function labelCoversVisibleWords(ariaLabel, visibleText) {
  const labelWords = new Set(wordsOf(ariaLabel));
  return wordsOf(visibleText).every((word) => labelWords.has(word));
}

function reportHiddenCanvasInButton(rel, content, buttonMatch, body, findings) {
  const hidden = /<canvas\b[^>]*\baria-hidden\s*=\s*["']true["']/.exec(body);
  if (!hidden) {
    return;
  }
  const offset = (buttonMatch.index ?? 0) + buttonMatch[0].length + hidden.index;
  findings.push({
    rule: 'Web:S6825',
    file: rel,
    line: lineNumberAt(content, offset),
    message: 'aria-hidden="true" must not be set on a <canvas> inside a focusable <button>.',
  });
}

function reportTitledChildInLabelledButton(rel, content, buttonMatch, body, findings) {
  const titled = /<[a-z][\w-]*\b[^>]*\s\[?title\]?\s*=/i.exec(body);
  if (!titled) {
    return;
  }
  const offset = (buttonMatch.index ?? 0) + buttonMatch[0].length + titled.index;
  findings.push({
    rule: 'Web:S7927',
    file: rel,
    line: lineNumberAt(content, offset),
    message: 'A child with title inside a <button> with aria-label adds visible label text.',
  });
}

function checkButtonAriaLabels(rel, content, lowerContent, findings) {
  for (const m of content.matchAll(/<button\b([^>]*)>/gs)) {
    const attrs = m[1] ?? '';
    const labelMatch = /\baria-label\s*=\s*["']([^"']+)["']/.exec(attrs);
    const body = findElementBody(content, lowerContent, m, '</button>');
    reportHiddenCanvasInButton(rel, content, m, body, findings);
    if (!labelMatch) {
      continue;
    }
    reportTitledChildInLabelledButton(rel, content, m, body, findings);
    const ariaLabel = labelMatch[1].trim();
    const visibleText = stripHtmlTags(stripHtmlComments(body))
      .replaceAll(ANGULAR_BLOCK_REGEX, ' ')
      .replaceAll(/\s+/g, ' ')
      .trim();
    const hasAlphaNum = /[\p{L}\p{N}]/u.test(visibleText);
    const isDynamic =
      !ariaLabel || !hasAlphaNum || ariaLabel.includes('{{') || visibleText.includes('{{');
    if (!isDynamic && !labelCoversVisibleWords(ariaLabel, visibleText)) {
      findings.push({
        rule: 'Web:S7927',
        file: rel,
        line: lineNumberAt(content, m.index ?? 0),
        message: `aria-label ("${ariaLabel}") must include visible button text ("${visibleText}").`,
      });
    }
  }
}

function stripHtmlComments(html) {
  let result = html;
  let start = result.indexOf('<!--');
  while (start !== -1) {
    const end = result.indexOf('-->', start + 4);
    if (end === -1) {
      result = result.slice(0, start);
      break;
    }
    result = `${result.slice(0, start)} ${result.slice(end + 3)}`;
    start = result.indexOf('<!--', start + 1);
  }
  return result;
}

function stripHtmlTags(html) {
  let out = '';
  let inTag = false;
  for (const ch of html) {
    if (ch === '<') {
      inTag = true;
      out += ' ';
    } else if (ch === '>') {
      inTag = false;
      out += ' ';
    } else if (!inTag) {
      out += ch;
    }
  }
  return out;
}

function checkHeadingAccessibility(rel, content, lowerContent, findings) {
  for (const m of content.matchAll(/<h([1-6])\b([^>]*)>/gi)) {
    const level = m[1];
    const attrs = m[2] ?? '';
    if (HEADING_ARIA_TEXT_REGEX.test(attrs)) {
      continue;
    }
    const body = findElementBody(content, lowerContent, m, `</h${level}>`);
    const textOnly = stripHtmlTags(stripHtmlComments(body)).replaceAll(/\s+/g, ' ').trim();
    if (!textOnly) {
      findings.push({
        rule: 'Web:S6850',
        file: rel,
        line: lineNumberAt(content, m.index ?? 0),
        message: `<h${level}> heading must contain accessible text content.`,
      });
    }
  }
}

export function checkHtmlParity(rel, content) {
  const findings = [];
  const lowerContent = content.toLowerCase();
  checkRoleReplacements(rel, content, findings);
  checkOpenTagRules(rel, content, findings);
  checkLabelElements(rel, content, lowerContent, findings);
  checkButtonAriaLabels(rel, content, lowerContent, findings);
  checkHeadingAccessibility(rel, content, lowerContent, findings);
  return findings;
}

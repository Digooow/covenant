import fs from 'node:fs';
import path from 'node:path';

export interface KnowledgeDocSection {
  readonly sourcePath: string;
  readonly title: string;
  readonly section: string;
  readonly content: string;
}

export interface KnowledgeSearchHit {
  readonly sourcePath: string;
  readonly title: string;
  readonly section: string;
  readonly score: number;
  readonly snippet: string;
}

const MAX_DOC_BYTES = 180_000;
const MAX_SNIPPET_CHARS = 480;
const NON_WORD_RE = /[^\p{L}\p{N}_-]+/gu;

function parseMarkdownHeading(
  rawLine: string,
): { readonly level: number; readonly text: string } | null {
  const trimmed = rawLine.trim();
  if (!trimmed.startsWith('#')) {
    return null;
  }
  let level = 0;
  while (level < trimmed.length && trimmed.codePointAt(level) === 35 && level <= 3) {
    level += 1;
  }
  if (level === 0 || level > 3 || trimmed.codePointAt(level) !== 32) {
    return null;
  }
  const text = trimmed.slice(level + 1).trim();
  return text ? { level, text } : null;
}

function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function tokenizeSearchTerms(query: string): readonly string[] {
  const tokens = normalizeText(query)
    .split(NON_WORD_RE)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
  return [...new Set(tokens)].slice(0, 16);
}

export function listAllowlistedKnowledgeFiles(repoRoot: string): readonly string[] {
  const candidates: string[] = [];
  for (const fixedRel of [
    'README.md',
    'AGENTS.md',
    'apps/mcp/README.md',
    'apps/web/src/styles/_tokens.scss',
  ]) {
    const abs = path.join(repoRoot, fixedRel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      candidates.push(fixedRel);
    }
  }

  const docsDir = path.join(repoRoot, 'docs');
  if (fs.existsSync(docsDir) && fs.statSync(docsDir).isDirectory()) {
    const entries = fs
      .readdirSync(docsDir, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() && entry.name.endsWith('.md') && !entry.name.endsWith('.private.md'),
      )
      .map((entry) => `docs/${entry.name}`)
      .sort((a, b) => a.localeCompare(b));
    candidates.push(...entries);
  }

  return candidates;
}

export function extractMarkdownSections(
  sourcePath: string,
  rawContent: string,
): readonly KnowledgeDocSection[] {
  const lines = rawContent.split(/\r?\n/);
  let docTitle = path.basename(sourcePath);
  let currentSection = 'Visão Geral';
  let buffer: string[] = [];
  const sections: KnowledgeDocSection[] = [];

  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text.length >= 20) {
      sections.push({
        sourcePath,
        title: docTitle,
        section: currentSection,
        content: text,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const heading = parseMarkdownHeading(line);
    if (!heading) {
      buffer.push(line);
      continue;
    }
    if (heading.level === 1 && docTitle === path.basename(sourcePath)) {
      docTitle = heading.text;
    }
    flush();
    currentSection = heading.text;
  }
  flush();

  return sections;
}

function scoreSection(
  section: KnowledgeDocSection,
  terms: readonly string[],
  normalizedPhrase: string,
): number {
  const bodyNorm = normalizeText(section.content);
  const headingNorm = normalizeText(`${section.title} ${section.section} ${section.sourcePath}`);
  let score = 0;

  if (
    normalizedPhrase.length >= 4 &&
    (bodyNorm.includes(normalizedPhrase) || headingNorm.includes(normalizedPhrase))
  ) {
    score += 6;
  }

  for (const term of terms) {
    if (headingNorm.includes(term)) {
      score += 3;
    }
    if (bodyNorm.includes(term)) {
      score += 1.5;
    }
  }
  return Number(score.toFixed(2));
}

function buildSnippet(content: string): string {
  const compact = content.replaceAll(/\s+/g, ' ').trim();
  if (compact.length <= MAX_SNIPPET_CHARS) {
    return compact;
  }
  return `${compact.slice(0, MAX_SNIPPET_CHARS - 3)}...`;
}

export function searchDevkitKnowledge(params: {
  readonly repoRoot: string;
  readonly query: string;
  readonly limit?: number;
}): {
  readonly query: string;
  readonly filesScanned: number;
  readonly hits: readonly KnowledgeSearchHit[];
} {
  const limit = Math.min(Math.max(params.limit ?? 5, 1), 10);
  const files = listAllowlistedKnowledgeFiles(params.repoRoot);
  const terms = tokenizeSearchTerms(params.query);
  const normalizedPhrase = normalizeText(params.query.trim());

  if (terms.length === 0) {
    return { query: params.query, filesScanned: files.length, hits: [] };
  }

  const scored: KnowledgeSearchHit[] = [];
  for (const relPath of files) {
    const absPath = path.join(params.repoRoot, relPath);
    const stat = fs.statSync(absPath);
    if (stat.size > MAX_DOC_BYTES) {
      continue;
    }
    const raw = fs.readFileSync(absPath, 'utf8');
    const sections = relPath.endsWith('.md')
      ? extractMarkdownSections(relPath, raw)
      : [
          {
            sourcePath: relPath,
            title: 'Tokens & Configuração',
            section: relPath,
            content: raw.slice(0, 6000),
          },
        ];

    for (const sec of sections) {
      const score = scoreSection(sec, terms, normalizedPhrase);
      if (score > 0) {
        scored.push({
          sourcePath: sec.sourcePath,
          title: sec.title,
          section: sec.section,
          score,
          snippet: buildSnippet(sec.content),
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.sourcePath.localeCompare(b.sourcePath));
  return {
    query: params.query,
    filesScanned: files.length,
    hits: scored.slice(0, limit),
  };
}

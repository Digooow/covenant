import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

const CANONICAL_ORIGIN = 'https://covenant-game.pages.dev';

interface RouteSeoSpec {
  readonly prefix: string;
  readonly title: string;
  readonly description: string;
  readonly indexable: boolean;
}

type RouteSeoTuple = readonly [
  prefix: string,
  title: string,
  description: string,
  indexable: boolean,
];

const DEFAULT_SEO_SPEC: RouteSeoSpec = {
  prefix: '/',
  title: 'Covenant — RPG Autoral Estilizado',
  description:
    'Covenant: RPG sandbox estilizado sem classes com forja 3D, evolução pela prática e mundo vivo compartilhado.',
  indexable: true,
};

const ROUTE_SEO_SPECS: readonly RouteSeoSpec[] = (
  [
    [
      '/inicio',
      'Portal do Aventureiro — Covenant',
      'Central do aventureiro no Covenant: forje seu herói sem classes, acompanhe crônicas e entre no mundo vivo.',
      true,
    ],
    [
      '/personagem',
      'Estúdio de Personagem 3D — Covenant',
      'Crie seu personagem sem classes com 7 atributos, radar heptagonal e forja 3D interativa.',
      true,
    ],
    [
      '/devkit',
      'Assistente Devkit IA — Covenant',
      'Orquestração LangGraph + Gemini com ferramentas MCP e aprovação humana.',
      false,
    ],
    [
      '/biblioteca',
      'Biblioteca de Crônicas — Covenant',
      'Acervo de crônicas e livros escritos pelos jogadores do Covenant.',
      false,
    ],
    [
      '/mundo',
      'Mundo Vivo — Covenant',
      'Exploração 3D e presença em tempo real pelas terras vivas de Covenant.',
      false,
    ],
    [
      '/combate',
      'Arena & Guildas — Covenant',
      'Combate tático sem classes e contratos de guilda em Covenant.',
      false,
    ],
    [
      '/admin',
      'Ops Console Admin — Covenant',
      'Console administrativo restrito de saúde, banco, Redis, Kafka e telemetria.',
      false,
    ],
  ] as const satisfies readonly RouteSeoTuple[]
).map(([prefix, title, description, indexable]) => ({
  prefix,
  title,
  description,
  indexable,
}));

export function resolveRouteSeoSpec(url: string): RouteSeoSpec {
  const cleanPath = (url.split('?')[0] ?? '/').split('#')[0] ?? '/';
  if (cleanPath === '' || cleanPath === '/') {
    return DEFAULT_SEO_SPEC;
  }
  return (
    ROUTE_SEO_SPECS.find(
      (spec) => cleanPath === spec.prefix || cleanPath.startsWith(`${spec.prefix}/`),
    ) ?? DEFAULT_SEO_SPEC
  );
}

@Injectable({ providedIn: 'root' })
export class SeoMetaService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private initialized = false;

  init(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    this.applyForUrl(this.router.url);
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        this.applyForUrl(event.urlAfterRedirects);
      });
  }

  applyForUrl(url: string): void {
    const cleanPath = (url.split('?')[0] ?? '/').split('#')[0] ?? '/';
    const spec = resolveRouteSeoSpec(cleanPath);
    const canonicalUrl = `${CANONICAL_ORIGIN}${cleanPath === '/' ? '/' : cleanPath}`;
    const robots = spec.indexable ? 'index,follow' : 'noindex,nofollow';

    this.title.setTitle(spec.title);
    this.meta.updateTag({ name: 'description', content: spec.description });
    this.meta.updateTag({ name: 'robots', content: robots });
    this.meta.updateTag({ property: 'og:title', content: spec.title });
    this.meta.updateTag({ property: 'og:description', content: spec.description });
    this.meta.updateTag({ property: 'og:url', content: canonicalUrl });
    this.meta.updateTag({ name: 'twitter:title', content: spec.title });
    this.meta.updateTag({ name: 'twitter:description', content: spec.description });
    this.updateCanonicalLink(canonicalUrl);
  }

  private updateCanonicalLink(href: string): void {
    const existing = this.doc.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (existing) {
      existing.setAttribute('href', href);
      return;
    }
    const link = this.doc.createElement('link');
    link.setAttribute('rel', 'canonical');
    link.setAttribute('href', href);
    this.doc.head.appendChild(link);
  }
}

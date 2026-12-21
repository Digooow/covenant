import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import seoData from './seo-meta.data.json';

const CANONICAL_ORIGIN = 'https://covenant-game.pages.dev';

interface RouteSeoSpec {
  readonly prefix: string;
  readonly title: string;
  readonly description: string;
  readonly indexable: boolean;
}

const DEFAULT_SEO_SPEC: RouteSeoSpec = seoData.defaultSpec;

const ROUTE_SEO_SPECS: readonly RouteSeoSpec[] = seoData.routes.map(
  ([prefix, title, description, indexable]) => ({
    prefix: String(prefix),
    title: String(title),
    description: String(description),
    indexable: Boolean(indexable),
  }),
);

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

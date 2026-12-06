import { Meta, Title } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SeoMetaService, resolveRouteSeoSpec } from './seo-meta.service';

describe('SeoMetaService (MEL-07)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), SeoMetaService],
    });
  });

  it('marks public routes indexable and private routes noindex', () => {
    expect(resolveRouteSeoSpec('/').indexable).toBe(true);
    expect(resolveRouteSeoSpec('/inicio').indexable).toBe(true);
    expect(resolveRouteSeoSpec('/personagem?criar=1').indexable).toBe(true);
    expect(resolveRouteSeoSpec('/devkit').indexable).toBe(false);
    expect(resolveRouteSeoSpec('/biblioteca').indexable).toBe(false);
    expect(resolveRouteSeoSpec('/mundo/explorar').indexable).toBe(false);
    expect(resolveRouteSeoSpec('/combate').indexable).toBe(false);
    expect(resolveRouteSeoSpec('/admin').indexable).toBe(false);
  });

  it('updates document title, robots, OpenGraph and canonical link per route', () => {
    const seo = TestBed.inject(SeoMetaService);
    const meta = TestBed.inject(Meta);
    const title = TestBed.inject(Title);

    seo.applyForUrl('/personagem');
    expect(title.getTitle()).toContain('Estúdio de Personagem 3D');
    expect(meta.getTag('name="robots"')?.content).toBe('index,follow');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://covenant-game.pages.dev/personagem',
    );

    seo.applyForUrl('/admin');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex,nofollow');
    expect(meta.getTag('name="twitter:title"')?.content).toContain('Ops Console Admin');
  });
});

import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { PrivacyConsentStore } from './privacy-consent.store';
import { QualityStore } from './quality.store';

interface FakeDocument {
  cookie: string;
  readonly documentElement: { readonly dataset: Record<string, string> };
  readonly createElement: ReturnType<typeof vi.fn>;
}

function fakeDocument(cookie = ''): FakeDocument {
  return {
    cookie,
    documentElement: { dataset: {} },
    createElement: vi.fn(() => ({ getContext: () => null })),
  };
}

function setup(page: FakeDocument): void {
  TestBed.configureTestingModule({
    providers: [{ provide: DOCUMENT, useValue: page }],
  });
}

describe('stores read the injected DOCUMENT, not the global one', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PrivacyConsentStore reads and writes the consent cookie on the injected document', () => {
    const saved = encodeURIComponent(
      JSON.stringify({
        version: 1,
        essential: true,
        functionalPreferences: false,
        optionalTelemetry: false,
        aiAssistantOptIn: false,
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    const page = fakeDocument(`other=1; covenant_consent=${saved}`);
    setup(page);

    const store = TestBed.inject(PrivacyConsentStore);
    expect(store.hasSavedChoice()).toBe(true);
    expect(store.consent()?.functionalPreferences).toBe(false);

    store.acceptAll();
    expect(page.cookie).toContain('covenant_consent=');
    expect(page.cookie).toContain('SameSite=Lax');
  });

  it('QualityStore probes WebGL with a canvas from the injected document', () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    const page = fakeDocument();
    setup(page);

    const store = TestBed.inject(QualityStore);

    expect(page.createElement).toHaveBeenCalledWith('canvas');
    expect(store.profile().webgl2Supported).toBe(false);
  });
});

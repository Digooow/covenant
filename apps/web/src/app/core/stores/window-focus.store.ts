import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';

/**
 * Indica se o jogo está em segundo plano (aba oculta, janela minimizada ou sem foco),
 * a partir de `visibilitychange`, `blur` e `focus`.
 */
@Injectable({ providedIn: 'root' })
export class WindowFocusStore implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly inBackgroundSignal = signal(false);

  readonly isInBackground = this.inBackgroundSignal.asReadonly();

  private readonly onFocusChange = () => {
    this.inBackgroundSignal.set(this.readIsInBackground());
  };

  constructor() {
    if (!this.isBrowser) {
      return;
    }
    this.inBackgroundSignal.set(this.doc.hidden);
    this.doc.addEventListener('visibilitychange', this.onFocusChange);
    globalThis.addEventListener('blur', this.onFocusChange);
    globalThis.addEventListener('focus', this.onFocusChange);
    globalThis.addEventListener('pagehide', this.onFocusChange);
    globalThis.addEventListener('pageshow', this.onFocusChange);
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) {
      return;
    }
    this.doc.removeEventListener('visibilitychange', this.onFocusChange);
    globalThis.removeEventListener('blur', this.onFocusChange);
    globalThis.removeEventListener('focus', this.onFocusChange);
    globalThis.removeEventListener('pagehide', this.onFocusChange);
    globalThis.removeEventListener('pageshow', this.onFocusChange);
  }

  private readIsInBackground(): boolean {
    return this.doc.hidden || !this.doc.hasFocus();
  }
}

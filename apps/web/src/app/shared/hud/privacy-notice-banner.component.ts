import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';

@Component({
  selector: 'cov-privacy-notice-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="privacy-banner" aria-label="Aviso de Cookies e Privacidade">
      <p class="privacy-banner__text">
        <strong>Cookies &amp; LGPD:</strong>
        usamos cookies estritamente necessários de sessão segura (HttpOnly) e armazenamento local
        para suas preferências. Nenhum rastreador de terceiros está ativo.
      </p>
      <div class="privacy-banner__actions">
        <button type="button" class="privacy-banner__btn" (click)="privacy.acceptEssentialOnly()">
          Apenas essenciais
        </button>
        <button type="button" class="privacy-banner__btn" (click)="privacy.openDialog()">
          Configurar
        </button>
        <button
          type="button"
          class="privacy-banner__btn privacy-banner__btn--primary"
          (click)="privacy.acceptAll()"
        >
          Aceitar tudo
        </button>
        <button
          type="button"
          class="privacy-banner__close"
          aria-label="Fechar aviso de Cookies e LGPD"
          (click)="privacy.acknowledgeNotice()"
        >
          ×
        </button>
      </div>
    </aside>
  `,
  styles: [
    `
      .privacy-banner {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--game-space-3);
        inline-size: min(68rem, calc(100vw - 1.5rem));
        margin: 0 auto var(--game-space-2);
        padding: var(--game-space-3) var(--game-space-4);
        border-radius: var(--game-radius-xs);
        border: 1px solid var(--game-border-gold-soft);
        border-image: url('/assets/ui-kit/panel-secondary.png') 24 / 12px / 0 stretch;
        background: var(--game-surface-solid);
        background-clip: padding-box;
        color: var(--game-ink-primary);
        box-shadow: var(--game-shadow-md);
      }

      .privacy-banner__text {
        flex: 1 1 20rem;
        margin: 0;
        min-inline-size: 0;
        font-size: 0.8125rem;
        line-height: 1.45;
        color: var(--game-ink-muted);
      }

      .privacy-banner__text strong {
        color: var(--game-ink-gold);
      }

      .privacy-banner__actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--game-space-2);
      }

      .privacy-banner__btn {
        min-block-size: 2.5rem;
        padding: 0.4rem 0.9rem;
        border-radius: var(--game-radius-xs);
        border: 1px solid var(--game-border-silver-soft);
        background: var(--game-ghost-bg);
        color: var(--game-ink-primary);
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        transition:
          border-color 150ms ease,
          color 150ms ease,
          background-color 150ms ease;
      }

      .privacy-banner__btn:hover {
        border-color: var(--game-border-gold);
        color: var(--game-ink-gold);
        background: var(--game-ghost-bg-hover);
      }

      .privacy-banner__btn--primary {
        border-color: var(--game-glass-border-gold);
        background: var(--game-glass-gold-bg);
        color: var(--game-glass-gold-ink);
        text-shadow: var(--game-glass-text-shadow);
        box-shadow: var(--game-glass-gold-inset);
      }

      .privacy-banner__btn--primary:hover {
        border-color: var(--game-gold-light);
        background: var(--game-glass-gold-bg-hover);
        color: var(--game-glass-gold-ink);
      }

      .privacy-banner__close {
        inline-size: 2.5rem;
        min-block-size: 2.5rem;
        border: 1px solid var(--game-glass-border-gold);
        border-radius: var(--game-radius-xs);
        background: var(--game-glass-control-bg);
        color: var(--game-ink-gold);
        font-size: 1.1rem;
        line-height: 1;
        cursor: pointer;
      }

      .privacy-banner__close:hover {
        color: var(--game-ink-primary);
      }

      @media (prefers-reduced-motion: reduce) {
        .privacy-banner__btn {
          transition: none;
        }
      }
    `,
  ],
})
export class PrivacyNoticeBannerComponent {
  readonly privacy = inject(PrivacyConsentStore);
}

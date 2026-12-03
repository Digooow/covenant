import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'cov-studio-panel-corners',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }

      .corner {
        position: absolute;
        inline-size: 1rem;
        block-size: 1rem;
        color: var(--game-ink-gold);
        opacity: 0.78;
      }

      .corner--tl {
        inset-block-start: -1px;
        inset-inline-start: -1px;
      }

      .corner--tr {
        inset-block-start: -1px;
        inset-inline-end: -1px;
        transform: rotate(90deg);
      }

      .corner--br {
        inset-block-end: -1px;
        inset-inline-end: -1px;
        transform: rotate(180deg);
      }

      .corner--bl {
        inset-block-end: -1px;
        inset-inline-start: -1px;
        transform: rotate(-90deg);
      }
    `,
  ],
  template: `
    @for (pos of corners; track pos) {
      <svg
        [class]="'corner corner--' + pos"
        viewBox="0 0 18 18"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M1 14V1H14" stroke="currentColor" stroke-width="1.4" />
        <path d="M4 9V4H9" stroke="currentColor" stroke-width="1" opacity="0.7" />
        <rect x="2.2" y="2.2" width="2.2" height="2.2" fill="currentColor" />
      </svg>
    }
  `,
})
export class StudioPanelCornersComponent {
  readonly corners = ['tl', 'tr', 'br', 'bl'] as const;
}

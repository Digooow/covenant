import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'cov-crest-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-shrink: 0;
      }

      img,
      svg {
        display: block;
        object-fit: contain;
      }
    `,
  ],
  template: `
    @if (variant() === 'geometric') {
      <svg
        [class]="svgClass()"
        [attr.width]="size()"
        [attr.height]="size()"
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="32" cy="32" r="29" stroke="currentColor" stroke-width="1.4" opacity="0.85" />
        <circle cx="32" cy="32" r="22" stroke="currentColor" stroke-width="1.1" opacity="0.7" />
        <ellipse
          cx="32"
          cy="32"
          rx="28"
          ry="17"
          transform="rotate(-32 32 32)"
          stroke="currentColor"
          stroke-width="1.1"
          opacity="0.75"
        />
        <ellipse
          cx="32"
          cy="32"
          rx="28"
          ry="17"
          transform="rotate(32 32 32)"
          stroke="currentColor"
          stroke-width="1.1"
          opacity="0.75"
        />
        <path
          d="M32 14L35.4 28.6L50 32L35.4 35.4L32 50L28.6 35.4L14 32L28.6 28.6Z"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="32" r="2.2" fill="currentColor" />
      </svg>
    } @else {
      <img
        [class]="svgClass()"
        [src]="crestSrc()"
        [attr.width]="size()"
        [attr.height]="size()"
        alt=""
        aria-hidden="true"
      />
    }
  `,
})
export class CovenantCrestMarkComponent {
  readonly size = input<number>(18);
  readonly svgClass = input<string>('hud-brand__crest');
  readonly variant = input<'seal' | 'crest' | 'geometric'>('seal');

  readonly crestSrc = computed(() =>
    this.variant() === 'crest'
      ? '/assets/brand/crest-title-256.png'
      : '/assets/brand/logo-seal.png',
  );
}

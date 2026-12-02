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

      img {
        display: block;
        object-fit: contain;
      }
    `,
  ],
  template: `
    <img
      [class]="svgClass()"
      [src]="crestSrc()"
      [attr.width]="size()"
      [attr.height]="size()"
      alt=""
      aria-hidden="true"
    />
  `,
})
export class CovenantCrestMarkComponent {
  readonly size = input<number>(18);
  readonly svgClass = input<string>('hud-brand__crest');
  readonly variant = input<'seal' | 'crest'>('seal');

  readonly crestSrc = computed(() =>
    this.variant() === 'crest'
      ? '/assets/brand/crest-title-256.png'
      : '/assets/brand/logo-seal.png',
  );
}

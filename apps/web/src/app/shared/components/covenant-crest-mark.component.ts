import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'cov-crest-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: inline-flex; flex-shrink: 0; }'],
  template: `
    <svg
      [class]="svgClass()"
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10.5" fill="var(--game-hud-crest-bg)" />
      <circle
        cx="12"
        cy="12"
        r="9.2"
        fill="none"
        stroke="var(--game-hud-crest-ring)"
        stroke-width="1.5"
      />
      <polygon
        points="12,3.4 18.6,12 12,20.6 5.4,12"
        fill="var(--game-hud-crest-facet)"
        stroke="var(--game-hud-crest-edge)"
        stroke-width="1.2"
        stroke-linejoin="round"
      />
      <polygon points="12,6.4 15.6,12 12,17.6 8.4,12" fill="var(--game-hud-crest-core)" />
      <circle cx="12" cy="12" r="1.4" fill="var(--game-hud-crest-spark)" />
    </svg>
  `,
})
export class CovenantCrestMarkComponent {
  readonly size = input<number>(18);
  readonly svgClass = input<string>('hud-brand__crest');
}

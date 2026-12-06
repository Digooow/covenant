import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { WorldTouchInputStore, normalizeStickVector } from '../services/world-touch-input.store';

const KNOB_TRAVEL_FACTOR = 0.5;

@Component({
  selector: 'cov-world-touch-controls',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-touch-controls.component.html',
  styleUrl: './world-touch-controls.component.scss',
})
export class WorldTouchControlsComponent {
  private readonly input = inject(WorldTouchInputStore);
  private readonly padRef = viewChild.required<ElementRef<HTMLElement>>('pad');
  private activePointerId: number | null = null;

  readonly knobTransform = computed(() => {
    const { x, y } = this.input.stick();
    const travel = KNOB_TRAVEL_FACTOR * 100;
    return `translate(${x * travel}%, ${y * travel}%)`;
  });

  onPadDown(event: PointerEvent): void {
    if (this.activePointerId !== null) return;
    this.activePointerId = event.pointerId;
    this.padRef().nativeElement.setPointerCapture?.(event.pointerId);
    this.updateStick(event);
  }

  onPadMove(event: PointerEvent): void {
    if (event.pointerId !== this.activePointerId) return;
    this.updateStick(event);
  }

  onPadUp(event: PointerEvent): void {
    if (event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.input.releaseStick();
  }

  onJump(): void {
    this.input.queueJump();
  }

  private updateStick(event: PointerEvent): void {
    event.preventDefault();
    const rect = this.padRef().nativeElement.getBoundingClientRect();
    const radius = rect.width / 2;
    const dx = event.clientX - (rect.left + radius);
    const dy = event.clientY - (rect.top + rect.height / 2);
    this.input.setStick(normalizeStickVector(dx, dy, radius));
  }
}

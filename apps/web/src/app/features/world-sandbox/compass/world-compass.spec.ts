import { TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import type { WorldViewHeading } from '../../../core/engine-ports/world-sandbox.port';
import { WorldCompassComponent } from './world-compass.component';
import {
  compassLetters,
  headingDegrees,
  normalizeDegrees,
  octantLabel,
  sameHeading,
} from './world-heading.model';
import { type FrameScheduler, injectHeadingSignal } from './world-heading.reader';

const QUARTER = Math.PI / 2;

function manualFrames(): FrameScheduler & { readonly tick: () => void; pending: number } {
  const queue: Array<() => void> = [];
  const frames = {
    pending: 0,
    request: (callback: () => void) => {
      queue.push(callback);
      frames.pending = queue.length;
      return queue.length;
    },
    cancel: () => {
      queue.length = 0;
      frames.pending = 0;
    },
    tick: () => {
      const callbacks = queue.splice(0);
      callbacks.forEach((callback) => callback());
      frames.pending = queue.length;
    },
  };
  return frames;
}

describe('World heading model', () => {
  it('turns engine radians (clockwise from +z) into whole degrees from north', () => {
    expect(headingDegrees(0)).toBe(0);
    expect(headingDegrees(QUARTER)).toBe(90);
    expect(headingDegrees(-QUARTER)).toBe(270);
    expect(headingDegrees(Math.PI * 3)).toBe(180);
    expect(normalizeDegrees(-450)).toBe(270);
  });

  it('names the eight directions in pt-BR', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315, 359].map(octantLabel)).toEqual([
      'N',
      'NE',
      'L',
      'SE',
      'S',
      'SO',
      'O',
      'NO',
      'N',
    ]);
  });

  it('places N at the top when the camera looks north and at the left when it looks east', () => {
    const north = compassLetters(0, 50, 30);
    expect(north.find((letter) => letter.label === 'N')).toMatchObject({ x: 50, y: 20 });
    const east = compassLetters(90, 50, 30);
    const n = east.find((letter) => letter.label === 'N');
    const l = east.find((letter) => letter.label === 'L');
    expect(n?.x).toBeCloseTo(20, 6);
    expect(n?.y).toBeCloseTo(50, 6);
    expect(l?.x).toBeCloseTo(50, 6);
    expect(l?.y).toBeCloseTo(20, 6);
  });

  it('compares headings by whole degrees', () => {
    expect(sameHeading({ camera: 1, facing: 2 }, { camera: 1, facing: 2 })).toBe(true);
    expect(sameHeading({ camera: 1, facing: 2 }, { camera: 1, facing: 3 })).toBe(false);
    expect(sameHeading(null, null)).toBe(true);
  });
});

@Component({ selector: 'cov-heading-probe', template: '' })
class HeadingProbeComponent {
  readonly source = signal<() => WorldViewHeading | null>(() => null);
  frames = manualFrames();
  readonly heading = injectHeadingSignal(() => this.source(), this.frames);
}

describe('injectHeadingSignal', () => {
  it('samples every frame and stops when the component is destroyed', () => {
    const fixture = TestBed.createComponent(HeadingProbeComponent);
    const probe = fixture.componentInstance;
    expect(probe.heading()).toBeNull();
    probe.source.set(() => ({ cameraRad: QUARTER, facingRad: Math.PI }));
    probe.frames.tick();
    expect(probe.heading()).toEqual({ camera: 90, facing: 180 });
    expect(probe.frames.pending).toBe(1);
    fixture.destroy();
    expect(probe.frames.pending).toBe(0);
  });
});

describe('WorldCompassComponent', () => {
  it('stays hidden without a heading and turns the dial with the camera', async () => {
    let heading: WorldViewHeading | null = null;
    const fixture = TestBed.createComponent(WorldCompassComponent);
    fixture.componentRef.setInput('read', () => heading);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.world-compass')).toBeNull();

    heading = { cameraRad: QUARTER, facingRad: Math.PI };
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fixture.detectChanges();

    expect(host.querySelector('.world-compass__readout')?.textContent?.trim()).toBe('L 90°');
    expect(host.querySelector('.world-compass')?.getAttribute('aria-label')).toContain(
      'personagem para S',
    );
    const letters = [...host.querySelectorAll('.world-compass__letter')];
    expect(letters.map((letter) => letter.textContent?.trim())).toEqual(['N', 'L', 'S', 'O']);
    expect(Number(letters[0]?.getAttribute('x'))).toBeLessThan(50);
    expect(fixture.componentInstance.dialTransform()).toBe('rotate(-90 50 50)');
    expect(fixture.componentInstance.heroTransform()).toBe('rotate(90 50 50)');
    expect(host.querySelectorAll('.world-compass__tick--major')).toHaveLength(4);
  });
});

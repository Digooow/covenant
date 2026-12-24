import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { WorldLoadProgress } from '../../../core/engine-ports/world-sandbox.port';
import { WorldLoadingScreenComponent } from './world-loading-screen.component';
import { WorldLoadFailureComponent } from './world-load-failure.component';
import {
  type WorldLoadFailure,
  type WorldSceneState,
  createWorldLoadingState,
} from './world-loading.state';

const PROGRESS: WorldLoadProgress = {
  reason: 'viagem',
  holding: true,
  fraction: 0.425,
  stages: [
    { id: 'physics', label: 'Física', done: 1, total: 1 },
    { id: 'terrain', label: 'Terreno em volta', done: 12, total: 25 },
    { id: 'position', label: 'Sua posição no mundo', done: 0, total: 1 },
  ],
};

describe('WorldLoadingScreenComponent', () => {
  it('shows the overall bar and the real progress of each stage', () => {
    TestBed.configureTestingModule({ imports: [WorldLoadingScreenComponent] });
    const fixture = TestBed.createComponent(WorldLoadingScreenComponent);
    fixture.componentRef.setInput('progress', PROGRESS);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.world-loading__title')?.textContent).toContain(
      'Carregando o destino',
    );
    const bar = host.querySelector<HTMLProgressElement>('progress.world-loading__bar');
    expect(bar?.value).toBe(42);
    const stages = Array.from(host.querySelectorAll('.world-loading__stage'));
    expect(stages).toHaveLength(3);
    expect(stages[0]?.classList.contains('is-done')).toBe(true);
    expect(stages[0]?.textContent).toContain('pronto');
    expect(stages[1]?.textContent).toContain('12 de 25');
    expect(stages[2]?.textContent).toContain('aguardando');
    expect(host.querySelector('.world-loading__elapsed')).toBeNull();
    fixture.componentRef.setInput('progress', { ...PROGRESS, elapsedMs: 12_700 });
    fixture.detectChanges();
    expect(host.querySelector('.world-loading__elapsed')?.textContent).toContain('12 s');
  });

  it('starts on the entry title with no stages before the first report', () => {
    TestBed.configureTestingModule({ imports: [WorldLoadingScreenComponent] });
    const fixture = TestBed.createComponent(WorldLoadingScreenComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.world-loading__title')?.textContent).toContain(
      'Preparando o mundo',
    );
    expect(host.querySelectorAll('.world-loading__stage')).toHaveLength(0);
  });
});

describe('createWorldLoadingState', () => {
  it('stays visible while mounting or holding and hides once released or failed', () => {
    const scene = signal<WorldSceneState>('loading');
    const loading = createWorldLoadingState(scene);
    expect(loading.visible()).toBe(true);
    loading.set(PROGRESS);
    loading.setState('ready');
    expect(scene()).toBe('ready');
    expect(loading.visible()).toBe(true);
    loading.set({ ...PROGRESS, holding: false });
    expect(loading.visible()).toBe(false);
    loading.reset();
    expect(loading.progress()).toBeNull();
    loading.setState('failed');
    expect(loading.visible()).toBe(false);
    expect(loading.failure()).toBe('error');
  });

  it('shows the reason instead of 0% forever and mounts again on retry', () => {
    const scene = signal<WorldSceneState>('loading');
    const loading = createWorldLoadingState(scene);
    loading.set(PROGRESS);
    loading.fail('timeout');
    expect(scene()).toBe('failed');
    expect(loading.visible()).toBe(false);
    loading.retry();
    expect(scene()).toBe('loading');
    expect(loading.failure()).toBeNull();
    expect(loading.progress()).toBeNull();
  });

  it('fails with the WebGL reason when the browser has no WebGL2', () => {
    const scene = signal<WorldSceneState>('loading');
    const loading = TestBed.runInInjectionContext(() =>
      createWorldLoadingState(scene, () => false),
    );
    TestBed.tick();
    expect(loading.failure()).toBe('webgl');
    expect(loading.visible()).toBe(false);
  });
});

describe('WorldLoadFailureComponent', () => {
  function render(reason: WorldLoadFailure) {
    TestBed.configureTestingModule({ imports: [WorldLoadFailureComponent] });
    const fixture = TestBed.createComponent(WorldLoadFailureComponent);
    fixture.componentRef.setInput('reason', reason);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  }

  it('explains a stalled mount and offers to try again', () => {
    const { fixture, host } = render('timeout');
    expect(host.textContent).toContain('90 segundos');
    let retried = false;
    fixture.componentInstance.retry.subscribe(() => (retried = true));
    host.querySelector('button')?.click();
    expect(retried).toBe(true);
  });

  it('keeps the words the context-loss check looks for', () => {
    expect(render('context').host.querySelector('[role="alert"]')?.textContent).toContain(
      'contexto perdido',
    );
  });

  it('asks for a browser restart without a retry button when WebGL2 is missing', () => {
    const { host } = render('webgl');
    expect(host.textContent).toContain('WebGL2');
    expect(host.querySelector('button')).toBeNull();
  });
});

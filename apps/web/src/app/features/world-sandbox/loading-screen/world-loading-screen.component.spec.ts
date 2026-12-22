import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { WorldLoadProgress } from '../../../core/engine-ports/world-sandbox.port';
import { WorldLoadingScreenComponent } from './world-loading-screen.component';
import { type WorldSceneState, createWorldLoadingState } from './world-loading.state';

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
  });
});

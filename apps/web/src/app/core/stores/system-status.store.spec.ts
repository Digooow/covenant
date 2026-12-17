import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { ReadinessResponse, SystemBootstrap } from '@covenant/shared';
import { SystemStatusStore } from './system-status.store';

const READY_URL = '/health/ready';
const BOOT_URL = '/api/v1/system/bootstrap';
const DOWN = { status: 503, statusText: 'Service Unavailable' } as const;

function readiness(status: ReadinessResponse['status'] = 'ok'): ReadinessResponse {
  const up = { status: 'up', latencyMs: 2 } as const;
  return {
    status,
    service: 'covenant-api',
    timestamp: '2026-12-17T00:00:00.000Z',
    uptimeSec: 30,
    dependencies: {
      postgres: up,
      redis: status === 'ok' ? up : { status: 'down', latencyMs: 0 },
      kafka: up,
      s3: up,
    },
  };
}

const BOOTSTRAP: SystemBootstrap = {
  service: 'covenant-api',
  phase: 'phase-3',
  timestamp: '2026-12-17T00:00:00.000Z',
  modules: [],
};

describe('SystemStatusStore', () => {
  let store: SystemStatusStore;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    store = TestBed.inject(SystemStatusStore);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('começa ocioso e fica carregando enquanto espera as duas respostas', () => {
    expect(store.state()).toEqual({ status: 'idle' });

    store.refresh();
    expect(store.state()).toEqual({ status: 'loading' });

    httpMock.expectOne(READY_URL).flush(readiness());
    expect(store.state()).toEqual({ status: 'loading' });
    httpMock.expectOne(BOOT_URL).flush(BOOTSTRAP);
    expect(store.state().status).toBe('success');
  });

  it('junta a prontidão e o bootstrap quando a API está no ar', () => {
    store.refresh();
    httpMock.expectOne(READY_URL).flush(readiness());
    httpMock.expectOne(BOOT_URL).flush(BOOTSTRAP);

    expect(store.state()).toEqual({
      status: 'success',
      data: { readiness: readiness(), bootstrap: BOOTSTRAP },
    });
  });

  it('usa o corpo do 503 quando a API responde que está degradada', () => {
    store.refresh();
    httpMock.expectOne(READY_URL).flush(readiness('degraded'), DOWN);
    httpMock.expectOne(BOOT_URL).flush(BOOTSTRAP);

    expect(store.state()).toEqual({
      status: 'success',
      data: { readiness: readiness('degraded'), bootstrap: BOOTSTRAP },
    });
  });

  it('mantém a prontidão e deixa o bootstrap nulo quando ele falha ou vem inválido', () => {
    store.refresh();
    httpMock.expectOne(READY_URL).flush(readiness());
    httpMock.expectOne(BOOT_URL).flush(null, DOWN);
    expect(store.state()).toEqual({
      status: 'success',
      data: { readiness: readiness(), bootstrap: null },
    });

    store.refresh();
    httpMock.expectOne(READY_URL).flush(readiness());
    httpMock.expectOne(BOOT_URL).flush({ service: '' });
    expect(store.state()).toEqual({
      status: 'success',
      data: { readiness: readiness(), bootstrap: null },
    });
  });

  it.each([
    ['um 503 sem corpo válido', () => httpMock.expectOne(READY_URL).flush({ erro: 'x' }, DOWN)],
    ['uma falha de rede', () => httpMock.expectOne(READY_URL).error(new ProgressEvent('error'))],
    ['um 200 fora do contrato', () => httpMock.expectOne(READY_URL).flush({ status: 'ok' })],
  ])('mostra o back-end offline, com nova tentativa, diante de %s', (_label, failReady) => {
    store.refresh();
    failReady();
    httpMock.expectOne(BOOT_URL).flush(BOOTSTRAP);

    const state = store.state();
    expect(state.status).toBe('error');
    if (state.status === 'error') {
      expect(state.error.code).toBe('API_UNREACHABLE');
      expect(state.error.retryable).toBe(true);
    }
  });

  it('cancela a consulta anterior quando refresh é chamado de novo', () => {
    store.refresh();
    const [firstReady] = httpMock.match(READY_URL);
    const [firstBoot] = httpMock.match(BOOT_URL);

    store.refresh();

    expect(firstReady?.cancelled).toBe(true);
    expect(firstBoot?.cancelled).toBe(true);
    httpMock.expectOne(READY_URL).flush(readiness());
    httpMock.expectOne(BOOT_URL).flush(BOOTSTRAP);
    expect(store.state().status).toBe('success');
  });

  it('cancela a consulta em andamento ao ser destruído', () => {
    store.refresh();
    const [ready] = httpMock.match(READY_URL);
    const [boot] = httpMock.match(BOOT_URL);

    store.ngOnDestroy();

    expect(ready?.cancelled).toBe(true);
    expect(boot?.cancelled).toBe(true);
    expect(store.state()).toEqual({ status: 'loading' });
  });
});

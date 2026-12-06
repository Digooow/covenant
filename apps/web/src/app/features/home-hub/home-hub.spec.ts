import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';
import { SystemStatusStore } from '../../core/stores/system-status.store';
import { WorldTickerStore } from '../../core/stores/world-ticker.store';
import {
  createAccountFixture,
  createCharacterSheetFixture,
  flushInitialRequests,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { HomeHubComponent } from './home-hub.component';

describe('HomeHubComponent (MEL-02)', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [HomeHubComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('renders visitor mode summary and locked library/explore controls', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(HomeHubComponent);
    fixture.detectChanges();
    flushInitialRequests(httpMock);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Modo visitante ativo');
    expect(host.textContent).toContain('Explorar Mundo 3D');
    expect(host.textContent).toContain('Biblioteca');
  });

  it('renders loading, error (with retry), empty and active character + ticker states', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    const systemStatus = TestBed.inject(SystemStatusStore);
    const ticker = TestBed.inject(WorldTickerStore);
    const roster = TestBed.inject(ActiveCharacterStore);

    const account = createAccountFixture();
    void auth.restoreSession();
    flushInitialRequests(httpMock, { authenticated: true, account });

    const fixture = TestBed.createComponent(HomeHubComponent);
    fixture.detectChanges();

    const rosterReq = httpMock.expectOne(
      (req) => req.method === 'GET' && req.url.startsWith('/api/v1/characters'),
    );
    expect(fixture.nativeElement.querySelector('.hub-skeleton')).not.toBeNull();

    rosterReq.flush({ message: 'Falha de rede' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
      'Falha de rede',
    );

    const retryBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Tentar novamente'),
    ) as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    const retryReq = httpMock.expectOne(
      (req) => req.method === 'GET' && req.url.startsWith('/api/v1/characters'),
    );
    retryReq.flush({ items: [], total: 0, limit: 20, offset: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nenhum personagem salvo ainda');

    const sheet = createCharacterSheetFixture({ name: 'Lyra Alvor' });
    roster.upsert(sheet);
    roster.select(sheet.id);
    ticker.handleGlobalEvent({
      eventId: '550e8400-e29b-41d4-a716-446655440900',
      eventType: 'book.published',
      accountId: account.id,
      username: 'KaelNorte',
      summary: 'Lyra Alvor publicou "Crônica Inicial".',
      occurredAt: new Date().toISOString(),
      traceId: null,
    });
    systemStatus.refresh();
    httpMock.expectOne('/health/ready').flush({
      status: 'ok',
      service: 'covenant-api',
      timestamp: new Date().toISOString(),
      uptimeSec: 12,
      dependencies: {
        postgres: { status: 'up', latencyMs: 1 },
        redis: { status: 'up', latencyMs: 1 },
        kafka: { status: 'up', latencyMs: 1 },
        s3: { status: 'up', latencyMs: 1 },
      },
    });
    httpMock.expectOne('/api/v1/system/bootstrap').flush({
      service: 'covenant-api',
      phase: 'phase-3',
      timestamp: new Date().toISOString(),
      modules: [],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Lyra Alvor');
    expect(text).toContain('Serviços online');
    expect(text).toContain('Lyra Alvor publicou "Crônica Inicial".');
    expect(text).toContain('PHASE-3');
    httpMock.verify();
  });
});

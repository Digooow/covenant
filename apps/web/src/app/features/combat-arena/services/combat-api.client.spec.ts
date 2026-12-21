import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { createCombatMatch } from '@covenant/shared';
import { firstValueFrom } from 'rxjs';
import { CombatApiClient } from './combat-api.client';

const MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';

describe('CombatApiClient', () => {
  let client: CombatApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    client = TestBed.inject(CombatApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('starts, fetches, and submits actions against combat endpoints with Zod parsing', async () => {
    const match = createCombatMatch(MATCH_ID);

    const startP = firstValueFrom(client.startMatch());
    const startReq = httpMock.expectOne('/api/v1/combat/matches');
    expect(startReq.request.method).toBe('POST');
    startReq.flush(match);
    await expect(startP).resolves.toMatchObject({ matchId: MATCH_ID });

    const currP = firstValueFrom(client.currentMatch());
    const currReq = httpMock.expectOne('/api/v1/combat/matches/current');
    expect(currReq.request.method).toBe('GET');
    currReq.flush(match);
    await expect(currP).resolves.toMatchObject({ matchId: MATCH_ID });

    const action = { type: 'guard' as const };
    const actP = firstValueFrom(client.submitAction(action));
    const actReq = httpMock.expectOne('/api/v1/combat/matches/current/actions');
    expect(actReq.request.method).toBe('POST');
    expect(actReq.request.body).toEqual(action);
    actReq.flush(match);
    await actP;
  });

  it('fails Zod validation on malformed match state', async () => {
    const promise = firstValueFrom(client.currentMatch());
    httpMock.expectOne('/api/v1/combat/matches/current').flush({ bad: true });
    await expect(promise).rejects.toThrow();
  });
});

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type CombatAction, type CombatMatchState, CombatMatchStateSchema } from '@covenant/shared';
import { map, type Observable } from 'rxjs';

const COMBAT_ENDPOINT = '/api/v1/combat/matches';

function parseMatch(raw: unknown): CombatMatchState {
  return CombatMatchStateSchema.parse(raw);
}

@Injectable({ providedIn: 'root' })
export class CombatApiClient {
  private readonly http = inject(HttpClient);

  startMatch(): Observable<CombatMatchState> {
    return this.http.post<unknown>(COMBAT_ENDPOINT, {}).pipe(map(parseMatch));
  }

  currentMatch(): Observable<CombatMatchState> {
    return this.http.get<unknown>(`${COMBAT_ENDPOINT}/current`).pipe(map(parseMatch));
  }

  submitAction(action: CombatAction): Observable<CombatMatchState> {
    return this.http
      .post<unknown>(`${COMBAT_ENDPOINT}/current/actions`, action)
      .pipe(map(parseMatch));
  }
}

import type http from 'node:http';
import {
  type CombatMatchState,
  CombatActionSchema,
  CombatRuleError,
  createCombatMatch,
  resolveCombatTurn,
} from '@covenant/shared';

const E2E_COMBAT_MATCH_ID = '550e8400-e29b-41d4-a716-446655440700';
const COMBAT_MATCHES_PATH = '/api/v1/combat/matches';

type JsonWriter = (res: http.ServerResponse, status: number, body: unknown) => void;

/**
 * BFF falso de `/api/v1/combat/matches`: usa as mesmas regras puras de
 * `@covenant/shared` que o servidor, então o E2E joga turnos de verdade.
 */
export async function handleE2eCombatRoute(context: {
  readonly req: http.IncomingMessage;
  readonly res: http.ServerResponse;
  readonly pathname: string;
  readonly matches: Map<string, CombatMatchState>;
  readonly readRequestBody: (req: http.IncomingMessage) => Promise<string>;
  readonly writeJson: JsonWriter;
}): Promise<boolean> {
  const { req, res, pathname, matches, writeJson } = context;
  if (!pathname.startsWith(COMBAT_MATCHES_PATH)) return false;
  const current = matches.get('current');

  if (pathname === COMBAT_MATCHES_PATH && req.method === 'POST') {
    const fresh = createCombatMatch(E2E_COMBAT_MATCH_ID);
    matches.set('current', fresh);
    writeJson(res, 201, fresh);
    return true;
  }
  if (pathname === `${COMBAT_MATCHES_PATH}/current` && req.method === 'GET') {
    writeJson(res, current ? 200 : 404, current ?? { message: 'Nenhuma batalha em andamento.' });
    return true;
  }
  if (pathname === `${COMBAT_MATCHES_PATH}/current/actions` && req.method === 'POST' && current) {
    const action = CombatActionSchema.parse(JSON.parse(await context.readRequestBody(req)));
    try {
      const next = resolveCombatTurn(current, action);
      matches.set('current', next);
      writeJson(res, 200, next);
    } catch (error) {
      if (!(error instanceof CombatRuleError)) throw error;
      writeJson(res, 422, { message: error.message });
    }
    return true;
  }
  writeJson(res, 404, { message: 'Rota de combate desconhecida.' });
  return true;
}

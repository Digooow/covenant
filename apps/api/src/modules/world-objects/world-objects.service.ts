import { Injectable } from '@nestjs/common';
import {
  CUTTABLE_OBJECT_KINDS,
  DEFAULT_WORLD_MAP_ID,
  FIXED_REGION,
  WORLD_OBJECT_CHANGES_PAGE_SIZE,
  WORLD_OBJECT_RULES,
  type RegionObject,
  type WorldObjectChange,
  type WorldObjectChangesPage,
  type WorldObjectCutIntent,
  type WorldObjectError,
  type WorldObjectErrorCode,
  type WorldObjectStateEvent,
  wrappedPlanarDelta,
} from '@covenant/shared';
import { WorldSyncService } from '../world/world-sync.service';
import { WorldObjectsRepository } from './world-objects.repository';
import { WorldRegionStore } from './world-region.store';

export type CutResult =
  | { readonly kind: 'ok'; readonly event: WorldObjectStateEvent }
  | { readonly kind: 'error'; readonly error: WorldObjectError };

const MESSAGES: Readonly<Record<WorldObjectErrorCode, string>> = {
  invalid_request: 'Pedido inválido.',
  unauthenticated: 'Entre na sua conta para cortar árvores.',
  rate_limited: 'Calma: espere um instante antes do próximo golpe.',
  not_in_world: 'Entre no mundo antes de cortar.',
  unknown_object: 'Esse objeto não existe nesta região.',
  not_cuttable: 'Isso não dá para cortar.',
  too_far: 'Chegue mais perto da árvore.',
  already_cut: 'Essa árvore já foi cortada.',
  unavailable: 'Não deu para cortar agora. Tente de novo.',
};

export function worldObjectError(code: WorldObjectErrorCode): WorldObjectError {
  return { code, message: MESSAGES[code] };
}

const fail = (code: WorldObjectErrorCode): CutResult => ({
  kind: 'error',
  error: worldObjectError(code),
});

/** Regras dos objetos fixos: o servidor confere o objeto, a distância e grava só a mudança. */
@Injectable()
export class WorldObjectsService {
  constructor(
    private readonly regions: WorldRegionStore,
    private readonly repository: WorldObjectsRepository,
    private readonly worldSync: WorldSyncService,
  ) {}

  async cut(
    connectionId: string,
    { mapId, objectId }: WorldObjectCutIntent,
    nowMs: number,
  ): Promise<CutResult> {
    if (this.worldSync.positionOf(connectionId)?.mapId !== mapId) {
      return fail('not_in_world');
    }
    const list = await this.regions.objects(FIXED_REGION.id);
    const object = list.byId(objectId);
    if (!object) return fail('unknown_object');
    if (!CUTTABLE_OBJECT_KINDS.has(object.kind)) return fail('not_cuttable');
    if (!this.reaches(connectionId, object)) return fail('too_far');
    const change: WorldObjectChange = {
      objectId,
      cutAtMs: nowMs,
      regrowAtMs: nowMs + WORLD_OBJECT_RULES.REGROW_MS,
    };
    const regionId = FIXED_REGION.id;
    const won = await this.repository.cut({ mapId, regionId, change });
    if (!won) return fail('already_cut');
    return { kind: 'ok', event: { mapId, change, serverNowMs: nowMs } };
  }

  async changes(
    regionId: string,
    after: string | undefined,
    nowMs: number,
  ): Promise<WorldObjectChangesPage> {
    const rows = await this.repository.listCut({
      mapId: DEFAULT_WORLD_MAP_ID,
      regionId,
      after,
      nowMs,
      take: WORLD_OBJECT_CHANGES_PAGE_SIZE + 1,
    });
    const changes = rows.slice(0, WORLD_OBJECT_CHANGES_PAGE_SIZE);
    const hasMore = rows.length > changes.length;
    return {
      changes,
      nextAfter: hasMore ? (changes.at(-1)?.objectId ?? null) : null,
      serverNowMs: nowMs,
    };
  }

  private reaches(connectionId: string, object: RegionObject): boolean {
    const actor = this.worldSync.positionOf(connectionId);
    if (!actor) return false;
    const delta = wrappedPlanarDelta(actor.layout, actor.position, object);
    return Math.hypot(delta.x, delta.z) <= WORLD_OBJECT_RULES.CUT_REACH_M;
  }
}

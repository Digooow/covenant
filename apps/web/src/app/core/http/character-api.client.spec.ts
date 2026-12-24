import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  buildCharacterVitalsState,
  buildInitialAttributes,
  CHARACTER_INITIAL_PRESETS,
  computeCharacterDerivedVitals,
  getCharacterOriginByKey,
} from '@covenant/shared';
import { firstValueFrom } from 'rxjs';
import { CharacterApiClient } from './character-api.client';

function sampleSheet() {
  const origin = getCharacterOriginByKey('highlands');
  const attrs = buildInitialAttributes(CHARACTER_INITIAL_PRESETS[0]!.allocation);
  const derived = computeCharacterDerivedVitals(1, attrs);
  const now = '2026-12-20T12:00:00.000Z';
  return {
    id: '660e8400-e29b-41d4-a716-446655440000',
    accountId: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Kael',
    originKey: origin.key,
    originLabel: origin.label,
    startingRegionName: origin.startingRegionName,
    classlessMode: true,
    appearance: {
      bodyModel: 'male' as const,
      skinTone: 'ochre' as const,
      hairStyle: 'short' as const,
      hairColor: 'obsidian' as const,
      outfitStyle: 'tunic' as const,
      outfitColor: 'slate' as const,
    },
    level: 1,
    totalSkillMilestones: 0,
    availableAttributePoints: 2,
    hexQ: origin.startingHex.q,
    hexR: origin.startingHex.r,
    hexZ: origin.startingHex.z,
    presenceMode: 'ONLINE' as const,
    attributes: attrs,
    vitals: buildCharacterVitalsState({ originKey: origin.key, derived }),
    starterKit: [...origin.starterKit],
    createdAt: now,
    updatedAt: now,
  };
}

describe('CharacterApiClient', () => {
  let client: CharacterApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    client = TestBed.inject(CharacterApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lists characters with pagination params and parses response schema', async () => {
    const sheet = sampleSheet();
    const promise = firstValueFrom(client.listCharacters(10, 5));
    const req = httpMock.expectOne('/api/v1/characters?limit=10&offset=5');
    expect(req.request.method).toBe('GET');
    req.flush({ items: [sheet], total: 1, limit: 10, offset: 5 });

    const res = await promise;
    expect(res.items[0]?.id).toBe(sheet.id);
  });

  it('encodes characterId on get, allocateAttributes, and updateAppearance', async () => {
    const sheet = sampleSheet();
    const unsafeId = 'id/with space';

    const getPromise = firstValueFrom(client.getCharacter(unsafeId));
    httpMock.expectOne('/api/v1/characters/id%2Fwith%20space').flush(sheet);
    await expect(getPromise).resolves.toMatchObject({ id: sheet.id });

    const allocBody = {
      allocations: {
        physique: 1,
        dexterity: 0,
        stamina: 0,
        magic: 0,
        perception: 0,
        willpower: 0,
        handling: 0,
      },
    };
    const allocPromise = firstValueFrom(client.allocateAttributes(unsafeId, allocBody));
    const allocReq = httpMock.expectOne('/api/v1/characters/id%2Fwith%20space/attributes/allocate');
    expect(allocReq.request.method).toBe('POST');
    expect(allocReq.request.body).toEqual(allocBody);
    allocReq.flush(sheet);
    await allocPromise;

    const patchBody = { appearance: sheet.appearance };
    const patchPromise = firstValueFrom(client.updateAppearance(unsafeId, patchBody));
    const patchReq = httpMock.expectOne('/api/v1/characters/id%2Fwith%20space/appearance');
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush(sheet);
    await patchPromise;
  });

  it('reads the saved inventory with encoded id and validates the response', async () => {
    const promise = firstValueFrom(client.getInventory('a/b'));
    httpMock.expectOne('/api/v1/characters/a%2Fb/inventory').flush({
      characterId: '660e8400-e29b-41d4-a716-446655440000',
      slotCount: 40,
      loadKg: 0,
      capacityKg: 45,
      version: 0,
      items: [],
    });
    await expect(promise).resolves.toMatchObject({ slotCount: 40, items: [] });
  });

  it('creates character and rejects malformed payloads at Zod boundary', async () => {
    const sheet = sampleSheet();
    const input = {
      name: 'Kael',
      originKey: 'highlands' as const,
      appearance: sheet.appearance,
      initialAttributes: CHARACTER_INITIAL_PRESETS[0]!.allocation,
    };
    const promise = firstValueFrom(client.createCharacter(input));
    const req = httpMock.expectOne('/api/v1/characters');
    expect(req.request.method).toBe('POST');
    req.flush({ invalid: true });

    await expect(promise).rejects.toThrow();
  });
});

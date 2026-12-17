import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type AccountProfile,
  BAZAAR_VETERAN_SHOWCASE,
  type CharacterSheet,
  type CharacterTrainingState,
  applySkillTrainingAction,
  createInitialTrainingState,
} from '@covenant/shared';
import { AuthStore } from '../../../core/stores/auth.store';
import {
  createAccountFixture,
  createCharacterSheetFixture,
} from '../../../testing/test-fixtures.spec-helper';
import { CharacterBazaarStore } from './character-bazaar.store';
import { CharacterStudioStore } from './character-studio.store';

describe('CharacterBazaarStore', () => {
  const sheet = createCharacterSheetFixture();
  let activeSheet: ReturnType<typeof signal<CharacterSheet | null>>;
  let activeTraining: ReturnType<typeof signal<CharacterTrainingState | null>>;
  let account: ReturnType<typeof signal<AccountProfile | null>>;

  function setup(): CharacterBazaarStore {
    activeSheet = signal<CharacterSheet | null>(sheet);
    activeTraining = signal<CharacterTrainingState | null>(
      createInitialTrainingState(sheet.attributes, 3),
    );
    account = signal<AccountProfile | null>(createAccountFixture());
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CharacterStudioStore,
          useValue: { activeSheet, activeTrainingState: activeTraining },
        },
        { provide: AuthStore, useValue: { account } },
      ],
    });
    return TestBed.inject(CharacterBazaarStore);
  }

  it('começa com a vitrine dos veteranos e sem aviso', () => {
    const store = setup();

    expect(store.listings()).toEqual(BAZAAR_VETERAN_SHOWCASE);
    expect(store.feedback()).toBeNull();
    expect(store.activeSheet()).toBe(sheet);
  });

  it('anuncia o personagem ativo no topo da vitrine com a taxa de 8%', () => {
    const store = setup();

    store.listActiveCharacter(10_000);

    const [first] = store.listings();
    expect(first).toMatchObject({
      id: `player-${sheet.id}`,
      characterName: sheet.name,
      askingPriceCoins: 10_000,
      sellerAlias: 'KaelNorte',
      totalMilestones: 3,
      topSkills: ['Viajante Recém-Chegado (0)'],
      isPlayerListing: true,
    });
    expect(store.listings()).toHaveLength(BAZAAR_VETERAN_SHOWCASE.length + 1);
    expect(store.feedback()).toBe(
      `${sheet.name} listado por 10000 moedas (taxa 8% = 800, líquido 9200).`,
    );
  });

  it('substitui o anúncio anterior do mesmo personagem e limita o preço mínimo', () => {
    const store = setup();

    store.listActiveCharacter(10_000);
    store.listActiveCharacter(5);

    const playerListings = store.listings().filter((item) => item.isPlayerListing);
    expect(playerListings).toHaveLength(1);
    expect(playerListings[0]?.askingPriceCoins).toBe(100);
    expect(store.feedback()).toContain('taxa 8% = 8, líquido 92');
  });

  it('usa "Visitante" como vendedor e lista as habilidades treinadas', () => {
    const store = setup();
    account.set(null);
    const trained = applySkillTrainingAction(
      createInitialTrainingState(sheet.attributes),
      'mastery_excalibur',
    ).nextState;
    activeTraining.set(trained);

    store.listActiveCharacter(1_000);

    const [first] = store.listings();
    expect(first?.sellerAlias).toBe('Visitante');
    expect(first?.topSkills.length).toBeGreaterThan(0);
    expect(first?.topSkills).not.toContain('Viajante Recém-Chegado (0)');
  });

  it('não anuncia nada sem personagem ou sem treino carregado', () => {
    const store = setup();
    activeSheet.set(null);
    store.listActiveCharacter(1_000);

    activeSheet.set(sheet);
    activeTraining.set(null);
    store.listActiveCharacter(1_000);

    expect(store.listings()).toEqual(BAZAAR_VETERAN_SHOWCASE);
    expect(store.feedback()).toBeNull();
  });

  it('remove um anúncio e avisa', () => {
    const store = setup();
    const target = BAZAAR_VETERAN_SHOWCASE[0];

    store.removeListing(target?.id ?? '');

    expect(store.listings().some((item) => item.id === target?.id)).toBe(false);
    expect(store.feedback()).toBe('Anúncio removido da vitrine do Bazar.');
  });

  it('simula a compra com a comissão do Escrow e ignora anúncios inexistentes', () => {
    const store = setup();
    const target = BAZAAR_VETERAN_SHOWCASE[0];

    store.simulatePurchase('anuncio-inexistente');
    expect(store.feedback()).toBeNull();

    store.simulatePurchase(target?.id ?? '');
    expect(store.feedback()).toContain(`compra de ${target?.characterName}`);
    expect(store.feedback()).toContain(`${target?.askingPriceCoins} moedas`);
  });
});

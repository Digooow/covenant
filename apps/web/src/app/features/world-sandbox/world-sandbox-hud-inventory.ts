import { type Signal, computed, inject } from '@angular/core';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { CharacterInventoryStore } from '../../core/stores/character-inventory.store';
import type { HudInventoryItem } from '../../shared/sandbox-hud/sandbox-hud.models';
import { toHudInventoryFromServer, toHudInventoryItems } from './world-sandbox-hud.mappers';

/**
 * Itens do HUD: a mochila salva no servidor quando ela chegou; antes disso,
 * ou no modo solo, o kit da ficha. Chame em contexto de injeção.
 */
export function injectHudInventoryItems(): Signal<readonly HudInventoryItem[]> {
  const roster = inject(ActiveCharacterStore);
  const inventory = inject(CharacterInventoryStore);
  return computed(() => {
    const saved = inventory.inventory();
    return saved
      ? toHudInventoryFromServer(saved)
      : toHudInventoryItems(roster.activeCharacter()?.starterKit);
  });
}

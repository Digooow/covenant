import { randomInt } from 'node:crypto';
import {
  type CraftError,
  type CraftErrorCode,
  type CraftedOutput,
  INVENTORY_RULES,
  type InventoryEntry,
  addItemToInventory,
  getItemDef,
  isStackableItem,
} from '@covenant/shared';

const CRAFT_ERROR_MESSAGES: Readonly<Record<CraftErrorCode, string>> = {
  unknown_recipe: 'Receita desconhecida.',
  character_not_found: 'Personagem não encontrado para esta conta.',
  not_in_world: 'Entre no mundo antes de criar itens.',
  too_far: 'Chegue mais perto da estação de trabalho.',
  missing_materials: 'Faltam materiais na mochila para esta receita.',
  inventory_full: 'A mochila não tem espaço para o que foi criado.',
  busy: 'Já existe uma criação em andamento.',
  nothing_pending: 'Nenhuma criação em andamento.',
  not_ready: 'A criação ainda não terminou.',
  conflict: 'A mochila mudou durante a criação. Tente buscar de novo.',
  invalid_request: 'Pedido de criação inválido.',
  rate_limited: 'Muitos pedidos de criação em sequência. Aguarde um instante.',
  unauthenticated: 'Entre na conta antes de usar a criação.',
  unavailable: 'Criação indisponível no momento. Tente novamente.',
};

export type CraftResult<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly error: CraftError };

export function craftOk<T>(value: T): CraftResult<T> {
  return { kind: 'ok', value };
}

export function craftError(code: CraftErrorCode): CraftError {
  return { code, message: CRAFT_ERROR_MESSAGES[code] };
}

export function craftFailure<T>(code: CraftErrorCode): CraftResult<T> {
  return { kind: 'error', error: craftError(code) };
}

const RANDOM_RESOLUTION = 1_000_000;

/** Sorteio uniforme em [0, 1) com o gerador criptográfico do Node. */
export function secureRandom(): number {
  return randomInt(0, RANDOM_RESOLUTION) / RANDOM_RESOLUTION;
}

/**
 * Põe o que foi criado na mochila. Itens únicos levam a assinatura do
 * personagem. Devolve `null` quando algo não coube.
 */
export function grantCraftedOutputs(
  entries: readonly InventoryEntry[],
  outputs: readonly CraftedOutput[],
  creatorCharacterId: string,
): readonly InventoryEntry[] | null {
  let current = entries;
  for (const output of outputs) {
    const item = getItemDef(output.itemKey);
    const signed = item !== undefined && !isStackableItem(item);
    const result = addItemToInventory(
      current,
      {
        itemKey: output.itemKey,
        quantity: output.quantity,
        quality: output.quality,
        creatorCharacterId: signed ? creatorCharacterId : null,
      },
      INVENTORY_RULES.BACKPACK_SLOTS,
    );
    if (result.status !== 'ok' || result.overflow > 0) return null;
    current = result.entries;
  }
  return current;
}

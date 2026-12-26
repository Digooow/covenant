import type { CloudCover } from '@covenant/shared';

const PUFFS = {
  /** Com o céu fechando, a camada contínua toma o lugar das nuvens soltas da mesma altura. */
  OVERCAST_FROM: 0.75,
  OVERCAST_KEEP: 0,
} as const;

function underDeck(value: number): number {
  const t = Math.min(1, Math.max(0, (value - PUFFS.OVERCAST_FROM) / (1 - PUFFS.OVERCAST_FROM)));
  return value * (1 - (1 - PUFFS.OVERCAST_KEEP) * t * t * (3 - 2 * t));
}

/**
 * Cobertura das nuvens soltas: o cirro alto agora é a camada fina de `world-cloud-deck.view.ts`
 * (as caixas esticadas viravam faixas duras no céu, 26/12), e no céu encoberto a camada contínua
 * toma o lugar das soltas, que apareciam brancas na frente da base escura da chuva.
 */
export function puffCover(cover: CloudCover): CloudCover {
  return { low: underDeck(cover.low), mid: underDeck(cover.mid), high: 0 };
}

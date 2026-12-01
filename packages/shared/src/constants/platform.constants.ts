export const HEALTH_PROBE_TIMEOUT_MS = 1500;
export const POSTGRES_PROBE_TIMEOUT_MS = 4000;

export interface PlatformModuleMeta {
  readonly id: 'character' | 'world' | 'combat';
  readonly label: string;
  readonly route: string;
  readonly shortcut: '1' | '2' | '3';
  readonly requiresAccount: boolean;
  readonly summary: string;
}

export const PLATFORM_MODULES: readonly PlatformModuleMeta[] = [
  {
    id: 'character',
    label: 'Personagem',
    route: '/personagem',
    shortcut: '1',
    requiresAccount: false,
    summary:
      'Crie seu personagem sem classes, distribua 7 atributos iniciais e evolua skills em cascata.',
  },
  {
    id: 'world',
    label: 'Mundo Vivo',
    route: '/mundo',
    shortcut: '2',
    requiresAccount: true,
    summary:
      'Planeta vivo em malha hexagonal com biomas, ciclos climáticos, construção e presença em tempo real.',
  },
  {
    id: 'combat',
    label: 'Arena & Guildas',
    route: '/combate',
    shortcut: '3',
    requiresAccount: true,
    summary:
      'Combate tático autoritativo, economia orgânica entre jogadores, expedições e contratos de guilda.',
  },
] as const;

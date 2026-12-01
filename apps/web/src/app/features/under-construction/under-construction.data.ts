export type UnderConstructionModuleId = 'world' | 'combat';

export interface UnderConstructionModuleConfig {
  readonly id: UnderConstructionModuleId;
  readonly route: string;
  readonly tabLabel: string;
  readonly requiresAccount: boolean;
  readonly badge: string;
  readonly title: string;
  readonly subtitle: string;
  readonly milestoneLabel: string;
  readonly progressPercent: number;
  readonly accentHue: 'amber' | 'sapphire' | 'crimson' | 'emerald';
  readonly realmCode: string;
  readonly realmName: string;
  readonly realmRole: string;
  readonly specs: readonly { readonly title: string; readonly detail: string }[];
}

export const UNDER_CONSTRUCTION_MODULES: Record<
  UnderConstructionModuleId,
  UnderConstructionModuleConfig
> = {
  world: {
    id: 'world',
    route: '/mundo',
    tabLabel: '2 Mundo Vivo',
    requiresAccount: true,
    badge: 'MÓDULO 02 · MUNDO HEXAGONAL VIVO · EM DESENVOLVIMENTO',
    title: 'Mundo Vivo — Módulo em construção',
    subtitle:
      'O planeta em malha hexagonal com biomas dinâmicos, estações climáticas, construção livre e presença cooperativa entra após a conclusão da Forja de Personagem e do assistente Devkit.',
    milestoneLabel: 'Próximo Marco · Sincronização WebSocket + Redis + Mundo Hex',
    progressPercent: 22,
    accentHue: 'emerald',
    realmCode: 'HEX-01',
    realmName: 'Porto Alvor & Terras Livres',
    realmRole: 'Região Inicial · Ecossistema Aberto & Rotinas Offline',
    specs: [
      {
        title: 'Malha Hexagonal 3D (60 FPS)',
        detail: 'Biomas contínuos com colisão Havok, elevação e câmera tática.',
      },
      {
        title: 'Presença & Rotinas Offline',
        detail: 'Seu personagem segue ofícios, guildas e vigília de modo seguro.',
      },
      {
        title: 'Eventos em Tempo Real',
        detail: 'Broadcast autoritativo via WebSockets, Redis Pub/Sub e Kafka.',
      },
    ],
  },
  combat: {
    id: 'combat',
    route: '/combate',
    tabLabel: '3 Arena & Guildas',
    requiresAccount: true,
    badge: 'MÓDULO 03 · COMBATE TÁTICO & ECONOMIA · EM DESENVOLVIMENTO',
    title: 'Arena & Guildas — Módulo em construção',
    subtitle:
      'O sistema de combate sem classes, duelos autoritativos PvE/PvP e marketplace com custódia (escrow) já possui as árvores de skill em cascata modeladas em @covenant/shared e será ativado na etapa seguinte.',
    milestoneLabel: 'Árvore Sem Nível Modelada em @covenant/shared · Integração Em Breve',
    progressPercent: 28,
    accentHue: 'crimson',
    realmCode: 'ARE-02',
    realmName: 'Cidadela do Pacto',
    realmRole: 'Arena Tática, Guildas & Bazar Escrow P2P',
    specs: [
      {
        title: 'Combate Sem Classes',
        detail: 'Armas, arcanismo e tática derivados diretamente dos 7 atributos.',
      },
      {
        title: 'Autoridade no Servidor',
        detail: 'Validação de turnos, stamina e hitbox física contra trapaças.',
      },
      {
        title: 'Bazar & Contratos de Guilda',
        detail: 'Economia orgânica de artesãos, escoltas e leilões entre contas.',
      },
    ],
  },
};

export const UNDER_CONSTRUCTION_TABS: readonly UnderConstructionModuleConfig[] = [
  UNDER_CONSTRUCTION_MODULES.world,
  UNDER_CONSTRUCTION_MODULES.combat,
];

import underConstructionData from './under-construction.data.json';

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
> = underConstructionData as Record<UnderConstructionModuleId, UnderConstructionModuleConfig>;

export const UNDER_CONSTRUCTION_TABS: readonly UnderConstructionModuleConfig[] = [
  UNDER_CONSTRUCTION_MODULES.world,
  UNDER_CONSTRUCTION_MODULES.combat,
];

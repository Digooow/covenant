import type { CharacterAttributeKey } from './character-presets';
import skillCatalogData from './data/character-skill-catalog.data.json';

export type SkillPillarKey = 'combat' | 'arcane_tactics' | 'professions';

export interface CharacterSkillNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly label: string;
  readonly pillar: SkillPillarKey;
  readonly trainable: boolean;
  readonly primaryAttr: CharacterAttributeKey;
  readonly secondaryAttr: CharacterAttributeKey;
  readonly weight: number;
  readonly halfScaleK: number;
  readonly description: string;
}

export interface CharacterEmergentArchetype {
  readonly key: string;
  readonly label: string;
  readonly signatureSkills: readonly string[];
  readonly roleSummary: string;
}

export interface CharacterProfessionGroup {
  readonly key: string;
  readonly label: string;
  readonly skillIds: readonly string[];
  readonly summary: string;
}

export const SKILL_CASCADE_RATIOS = [1, 0.65, 0.45, 0.3, 0.2, 0.1] as const;

export const SKILL_PILLAR_META: ReadonlyArray<{
  readonly key: SkillPillarKey;
  readonly label: string;
  readonly hint: string;
}> = skillCatalogData.pillars as ReadonlyArray<{
  readonly key: SkillPillarKey;
  readonly label: string;
  readonly hint: string;
}>;

const SKILL_RAW_ENTRIES: readonly string[] = skillCatalogData.skills;

function parseSkillNode(raw: string): CharacterSkillNode {
  const [
    id,
    parentRaw,
    label,
    pillarRaw,
    trainableRaw,
    primaryAttr,
    secondaryAttr,
    weightRaw,
    kRaw,
    description,
  ] = raw.split('|') as [
    string,
    string,
    string,
    SkillPillarKey,
    string,
    CharacterAttributeKey,
    CharacterAttributeKey,
    string,
    string,
    string,
  ];
  return {
    id,
    parentId: parentRaw || null,
    label,
    pillar: pillarRaw,
    trainable: trainableRaw === '1',
    primaryAttr,
    secondaryAttr,
    weight: Number(weightRaw),
    halfScaleK: Number(kRaw),
    description,
  };
}

export const CHARACTER_SKILL_NODES: readonly CharacterSkillNode[] = SKILL_RAW_ENTRIES.map((entry) =>
  parseSkillNode(entry),
);

const PROFESSION_GROUP_RAW: readonly string[] = skillCatalogData.professionGroups;

export const CHARACTER_PROFESSION_GROUPS: readonly CharacterProfessionGroup[] =
  PROFESSION_GROUP_RAW.map((raw) => {
    const [key, label, ids, summary] = raw.split('|') as [string, string, string, string];
    return { key, label, skillIds: ids.split(',').filter(Boolean), summary };
  });

const ARCHETYPE_RAW: readonly string[] = skillCatalogData.archetypes;

export const CHARACTER_EMERGENT_ARCHETYPES: readonly CharacterEmergentArchetype[] =
  ARCHETYPE_RAW.map((raw) => {
    const [key, label, ids, roleSummary] = raw.split('|') as [string, string, string, string];
    return { key, label, signatureSkills: ids.split(',').filter(Boolean), roleSummary };
  });

export const DEFAULT_EMERGENT_ARCHETYPE: CharacterEmergentArchetype =
  skillCatalogData.defaultArchetype;

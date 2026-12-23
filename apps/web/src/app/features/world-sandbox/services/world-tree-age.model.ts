import treeData from './world-tree-procedural.data.json';
import {
  TREE_SPECIES,
  type TreeLevelParams,
  type TreeProfile,
  type TreeSpeciesKey,
} from './world-tree-skeleton.model';

/**
 * Fases da vida das árvores procedurais (doc 36 §6): de broto de meio metro a gigante de
 * 100 m. Cada fase tem forma própria (muda fina e com poucos galhos, velha de tronco
 * grosso e copa larga, gigante com tronco limpo e alto e copa que cobre uma área grande),
 * não só a mesma árvore esticada. As folhas guardam tamanho real; nas gigantes os cards
 * crescem para a copa caber no orçamento de triângulos.
 */
export type AgeClass = (typeof treeData.ageClasses)[number];
export type AgeClassKey = AgeClass['key'];

export const AGE_CLASSES: readonly AgeClass[] = treeData.ageClasses;
const SLOT_COUNT = treeData.rules.slotCount;
const SPECIES_ORDER: readonly TreeSpeciesKey[] = ['carvalho', 'ipe'];

function adjustLevel(level: TreeLevelParams, index: number, age: AgeClass): TreeLevelParams {
  if (index === 0) return { ...level, lengthRatio: level.lengthRatio * age.trunkLengthMul };
  const extra = age.childrenAdd[index - 1] ?? 0;
  return {
    ...level,
    children: Math.max(2, level.children + extra),
    angleDeg: level.angleDeg + age.angleAddDeg,
  };
}

/** Espécie com a forma da fase: menos níveis de galho na muda, mais galhos na velha. */
export function treeProfile(key: TreeSpeciesKey, age: AgeClass): TreeProfile {
  const species = TREE_SPECIES[key];
  const levels = species.levels
    .slice(0, age.maxLevel + 1)
    .map((level, index) => adjustLevel(level, index, age));
  return {
    ...species,
    key,
    levels,
    trunkRadius: species.trunkRadius * age.radiusMul,
    leafSizeM: age.leafSizeM,
    leavesPerTwig: age.leavesPerTwig,
    barkMaxLevel: age.barkMaxLevel,
  };
}

/** Uma árvore do sorteio: espécie, fase, variação da forma e altura de referência. */
export interface TreeSlot {
  readonly key: TreeSpeciesKey;
  readonly age: AgeClass;
  readonly variant: number;
}

/** Formas diferentes que existem (espécie × fase × variação): cada uma vira um template. */
export function distinctTreeSlots(): TreeSlot[] {
  return AGE_CLASSES.flatMap((age) =>
    SPECIES_ORDER.flatMap((key) =>
      Array.from({ length: age.variants }, (_, variant) => ({ key, age, variant })),
    ),
  );
}

/**
 * Lista do sorteio com `slotCount` vagas (o `variant` de cada árvore escolhe uma), na
 * proporção dos pesos: muitas jovens e adultas, poucas velhas, raras emergentes e gigantes.
 */
export function weightedTreeSlots(distinct: readonly TreeSlot[] = distinctTreeSlots()): TreeSlot[] {
  const totalWeight = AGE_CLASSES.reduce((sum, age) => sum + age.weight, 0);
  const slots: TreeSlot[] = [];
  for (const age of AGE_CLASSES) {
    const forms = distinct.filter((slot) => slot.age.key === age.key);
    const count = Math.max(1, Math.round((age.weight / totalWeight) * SLOT_COUNT));
    for (let i = 0; i < count; i += 1) {
      const form = forms[i % forms.length];
      if (form) slots.push(form);
    }
  }
  return spread(slots);
}

/** Mistura a lista sem sorteio (passo primo): fases e espécies ficam espalhadas. */
function spread<T>(items: readonly T[]): T[] {
  const step = 7919;
  return items.map((_, i) => items[(i * step) % items.length] as T);
}

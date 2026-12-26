import { describe, expect, it } from 'vitest';
import {
  COMBAT_REALTIME,
  SHARED_STAMINA_RULES,
  WORLD_CREATURE_CATALOG,
  computeAttackCooldownMs,
  computeCombatDefense,
  computeCritChance,
  computeMeleePower,
  computeRealtimeDamage,
  deterministicCampsForRegion,
  getWorldCreatureSpec,
  isDodgeInvulnerable,
  isTargetInMeleeArc,
  scaleCreatureForRegion,
} from './combat-realtime-rules';
import { getWorldMapLayout, worldPeriod, wrappedPlanarDelta } from './world-map-layout';
import { isInsidePlaza, worldSpawnPosition } from './world-terrain-field';

describe('combat-realtime-rules', () => {
  const layout = getWorldMapLayout('atlas');

  it('alinha constantes de stamina com CHIBI_STAMINA', () => {
    expect(SHARED_STAMINA_RULES).toEqual({
      SPRINT_DRAIN_PER_SEC: 20,
      DASH_COST: 12,
      REGEN_PER_SEC: 15,
      REGEN_DELAY_SEC: 0.8,
      RESUME_FRACTION: 0.2,
    });
    expect(COMBAT_REALTIME.DODGE_STAMINA_COST).toBe(12);
    expect(COMBAT_REALTIME.STAMINA_REGEN_PER_SEC).toBe(15);
    expect(COMBAT_REALTIME.STAMINA_REGEN_DELAY_MS).toBe(800);
  });

  it('reproduz os exemplos do GDD para personagem novo (FIS 5, DES 5, PER 5, arma 10)', () => {
    const power = computeMeleePower(COMBAT_REALTIME.STARTER_WEAPON_POWER, 5);
    const defense = computeCombatDefense(0, 5);
    const cooldownMs = computeAttackCooldownMs(5);
    const crit = computeCritChance(5);
    const raider = getWorldCreatureSpec('saqueador_bruma');

    expect(power).toBe(17);
    expect(defense).toBe(2);
    expect(cooldownMs).toBe(800);
    expect(crit).toBeCloseTo(0.025, 6);

    const playerHit = computeRealtimeDamage({
      power,
      defense: raider.defense,
      isCrit: false,
      guarded: false,
    });
    expect(playerHit).toBe(14);
    expect(Math.ceil(raider.maxHp / playerHit)).toBe(5);

    const raiderHit = computeRealtimeDamage({
      power: raider.power,
      defense,
      isCrit: false,
      guarded: false,
    });
    const raiderGuarded = computeRealtimeDamage({
      power: raider.power,
      defense,
      isCrit: false,
      guarded: true,
    });
    expect(raiderHit).toBe(12);
    expect(raiderGuarded).toBe(6);
  });

  it('reproduz personagem treinado (FIS 40, DES 30, PER 50) e dano mínimo 1', () => {
    expect(computeMeleePower(10, 40)).toBe(70);
    expect(computeAttackCooldownMs(30)).toBe(500);
    expect(computeAttackCooldownMs(100)).toBe(450);
    expect(computeCritChance(50)).toBe(0.25);
    expect(computeCritChance(200)).toBe(0.25);
    expect(computeCritChance(-5)).toBe(0);

    expect(computeRealtimeDamage({ power: 70, defense: 3, isCrit: false, guarded: false })).toBe(
      67,
    );
    expect(computeRealtimeDamage({ power: 10, defense: 2, isCrit: true, guarded: false })).toBe(12);
    expect(computeRealtimeDamage({ power: 2, defense: 20, isCrit: false, guarded: false })).toBe(1);
    expect(computeRealtimeDamage({ power: 2, defense: 20, isCrit: true, guarded: true })).toBe(1);
    expect(computeRealtimeDamage({ power: 5, defense: 2, isCrit: false, guarded: true })).toBe(2);
  });

  it('valida arco corpo a corpo com tolerância e contorno toroidal do mapa', () => {
    const period = worldPeriod(layout);
    const origin = { x: period.x / 2 - 1, z: 0 };
    const wrappedTarget = { x: -period.x / 2 + 1.2, z: 0 };

    expect(
      isTargetInMeleeArc({
        layout,
        origin,
        yawRad: Math.PI / 2,
        target: wrappedTarget,
      }),
    ).toBe(true);

    expect(
      isTargetInMeleeArc({
        layout,
        origin,
        yawRad: -Math.PI / 2,
        target: wrappedTarget,
      }),
    ).toBe(false);

    expect(
      isTargetInMeleeArc({
        layout,
        origin: { x: 0, z: 0 },
        yawRad: 0,
        target: { x: 0, z: COMBAT_REALTIME.MELEE_RANGE_M + COMBAT_REALTIME.MELEE_TOLERANCE_M },
      }),
    ).toBe(true);

    expect(
      isTargetInMeleeArc({
        layout,
        origin: { x: 0, z: 0 },
        yawRad: 0,
        target: {
          x: 0,
          z: COMBAT_REALTIME.MELEE_RANGE_M + COMBAT_REALTIME.MELEE_TOLERANCE_M + 0.05,
        },
      }),
    ).toBe(false);

    expect(
      isTargetInMeleeArc({
        layout,
        origin: { x: 10, z: 10 },
        yawRad: 0,
        target: { x: 10, z: 10 },
      }),
    ).toBe(true);
  });

  it('respeita janela de invulnerabilidade da esquiva (300 ms)', () => {
    expect(isDodgeInvulnerable(null, 1_000)).toBe(false);
    expect(isDodgeInvulnerable(1_000, 999)).toBe(false);
    expect(isDodgeInvulnerable(1_000, 1_000)).toBe(true);
    expect(isDodgeInvulnerable(1_000, 1_299)).toBe(true);
    expect(isDodgeInvulnerable(1_000, 1_300)).toBe(false);
  });

  it('escala criaturas por nível de perigo da região sem mutar o catálogo', () => {
    const base = WORLD_CREATURE_CATALOG.arqueira_pantano;
    const scaled0 = scaleCreatureForRegion(base, 0);
    const scaled2 = scaleCreatureForRegion(base, 2);

    expect(scaled0.maxHp).toBe(40);
    expect(scaled0.power).toBe(11);
    expect(scaled2.maxHp).toBe(80);
    expect(scaled2.power).toBe(22);
    expect(base.maxHp).toBe(40);
  });

  it('gera acampamentos determinísticos no anel 300–800 m fora da praça com 3 criaturas', () => {
    const spawn = worldSpawnPosition(layout);
    const first = deterministicCampsForRegion(layout, 1, -2);
    const second = deterministicCampsForRegion(layout, 1, -2);
    const other = deterministicCampsForRegion(layout, 2, 3);

    expect(first).toEqual(second);
    expect(first).toHaveLength(1);
    const camp = first[0];
    expect(camp).toBeDefined();
    if (!camp) return;

    expect(camp.creatures).toHaveLength(COMBAT_REALTIME.CAMP_CREATURE_COUNT);
    expect(isInsidePlaza(layout, camp.center)).toBe(false);

    const delta = wrappedPlanarDelta(layout, spawn, camp.center);
    const dist = Math.hypot(delta.x, delta.z);
    expect(dist).toBeGreaterThanOrEqual(COMBAT_REALTIME.CAMP_MIN_RADIUS_M);
    expect(dist).toBeLessThanOrEqual(COMBAT_REALTIME.CAMP_MAX_RADIUS_M);

    const otherCamp = other[0];
    expect(otherCamp?.campId).not.toBe(camp.campId);
    expect(otherCamp?.center).not.toEqual(camp.center);
    for (const mob of camp.creatures) {
      expect(isInsidePlaza(layout, mob.homePosition)).toBe(false);
    }
  });
});

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { cloudDecksFor } from '@covenant/shared';
import {
  CLOUD_DECK_VIEW,
  createWorldCloudDecks,
  deckRainAbove,
  deckSide,
} from './world-cloud-deck.view';
import { CLOUD_DECK_SHADER, deckShaderSource } from './world-cloud-deck.shader';
import { CLOUD_VEIL, veilDistance } from './world-cloud-veil.view';
import { puffCover } from './world-cloud-puffs.model';
import { worldNearFirstCompare } from './world-render-order.model';
import deckShaders from './world-cloud-deck-shaders.data.json';

describe('camadas grossas de nuvem e véu de dentro', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function scene(): Scene {
    const engine = new NullEngine();
    const created = new Scene(engine);
    const camera = new ArcRotateCamera('cam', 0, 1, 12, Vector3.Zero(), created);
    created.activeCamera = camera;
    disposables.push(() => {
      created.dispose();
      engine.dispose();
    });
    return created;
  }

  const overcast = { low: 1, mid: 0, high: 0 };
  const frame = (y: number, cover = overcast) => ({
    eye: new Vector3(100, y, 200),
    nowMs: 1_800_000_000_000,
    cover,
    storm: 0,
    flash: 0,
  });

  function meshes(created: Scene, name: string) {
    const solid = created.getMeshByName(name);
    const soft = created.getMeshByName(`${name}-soft`);
    if (!solid || !soft) throw new Error(`malha ${name} ausente`);
    return { solid, soft };
  }

  it('mostra a base de baixo, some por dentro e mostra o topo de cima', () => {
    const created = scene();
    const decks = createWorldCloudDecks(created, 'lite', 4_000);
    const low = cloudDecksFor(overcast)[0];
    if (!low) throw new Error('camada baixa ausente');
    const layer = meshes(created, 'world-cloud-deck-low');
    decks.update(frame(2));
    expect(layer.solid.isVisible).toBe(true);
    expect(layer.solid.position.y).toBe(low.baseM);
    expect(decks.coverAbove()).toBeGreaterThan(0.95);
    expect(decks.inside()).toBe(0);
    decks.update(frame((low.baseM + low.topM) / 2));
    expect(layer.solid.isVisible).toBe(false);
    expect(layer.soft.position.y).toBe(low.baseM);
    expect(created.getMeshByName('world-cloud-deck-low-wall')?.position.y).toBe(low.topM);
    expect(decks.inside()).toBeGreaterThan(0.95);
    expect(created.getMeshByName('world-cloud-veil-solid')?.isVisible).toBe(true);
    decks.update(frame(low.topM + 500));
    expect(created.getMeshByName('world-cloud-deck-low-wall')?.isVisible).toBe(false);
    expect(layer.solid.isVisible).toBe(true);
    expect(layer.solid.position.y).toBe(low.topM);
    expect(decks.coverAbove()).toBe(0);
    expect(created.getMeshByName('world-cloud-veil-solid')?.isVisible).toBe(false);
    decks.dispose();
    expect(layer.solid.isDisposed()).toBe(true);
  });

  it('de baixo, com céu parcial, deixa o desenho para as nuvens soltas', () => {
    const created = scene();
    const decks = createWorldCloudDecks(created, 'lite', 4_000);
    const partial = { low: 0.75, mid: 0, high: 0 };
    const coverage = cloudDecksFor(partial)[0]?.coverage ?? 0;
    expect(coverage).toBeLessThan(CLOUD_DECK_VIEW.UNDERSIDE_MIN_COVERAGE);
    decks.update(frame(2, partial));
    expect(meshes(created, 'world-cloud-deck-low').soft.isVisible).toBe(false);
    decks.update(frame(5_000, partial));
    expect(meshes(created, 'world-cloud-deck-low').soft.isVisible).toBe(true);
  });

  it('desenha o cirro só na passada transparente', () => {
    const created = scene();
    const decks = createWorldCloudDecks(created, 'lite', 4_000);
    decks.update(frame(2, { low: 0, mid: 0, high: 1 }));
    const high = meshes(created, 'world-cloud-deck-high');
    expect(high.soft.isVisible).toBe(true);
    expect(high.solid.isVisible).toBe(false);
  });

  it('põe o miolo das camadas e o véu opaco antes de todos os opacos', () => {
    const created = scene();
    createWorldCloudDecks(created, 'lite', 4_000);
    const solid = meshes(created, 'world-cloud-deck-low').solid;
    const near = { getMesh: () => ({ uniqueId: 1 }), _distanceToCamera: 1 };
    const deck = { getMesh: () => solid, _distanceToCamera: 9_000 };
    expect(worldNearFirstCompare(deck, near)).toBeLessThan(0);
    expect(worldNearFirstCompare(near, deck)).toBeGreaterThan(0);
  });

  it('põe o véu logo além do herói', () => {
    expect(veilDistance(0.4, 12)).toBe(12 + CLOUD_VEIL.BEYOND_HERO_M);
    expect(veilDistance(0.4, null)).toBe(CLOUD_VEIL.MIN_DISTANCE_M);
    expect(veilDistance(32, 4)).toBe(48);
  });

  it('monta os shaders com o mesmo ruído da CPU e a passada opaca marcada', () => {
    const solid = deckShaderSource(deckShaders.deckFragment, true, 'ultra');
    expect(solid).toContain('#define DECK_OPAQUE');
    expect(solid).toContain('float deckHash');
    expect(solid).toContain('vec3 deckColumn');
    expect(solid).toContain('vec3 ambient = deckAmbient();');
    expect(solid).toContain('deckVolumeLightFast(');
    expect(solid).toContain('texture2D(deckNoiseTex,');
    expect(solid).not.toContain('__DECK_NOISE__');
    expect(solid).not.toContain('__DECK_LIGHT__');
    const veil = deckShaderSource(deckShaders.veilFragment, false, 'ultra');
    expect(veil).toContain('vec3 ambient = deckAmbient();');
    expect(deckShaderSource(deckShaders.deckFragment, false, 'ultra')).not.toContain(
      '#define DECK_OPAQUE',
    );
  });

  it('percorre a faixa por dentro com mais passos nos perfis mais fortes', () => {
    const steps = (tier: 'ultra' | 'balanced' | 'lite'): number =>
      Number(/#define DECK_STEPS (\d+)/.exec(deckShaderSource([], false, tier))?.[1]);
    expect(steps('ultra')).toBe(CLOUD_DECK_SHADER.STEPS.ultra);
    expect(steps('ultra')).toBeGreaterThan(steps('balanced'));
    expect(steps('balanced')).toBeGreaterThan(steps('lite'));
    expect(deckShaderSource([], false, 'lite')).toMatch(/#define DECK_FADE_M 180\.0/);
  });

  it('com a câmera na altura da camada mostra as paredes em volta (topo e base)', () => {
    const [low] = cloudDecksFor(overcast);
    expect(deckSide(low, (low?.baseM ?? 0) + 10)).toBe('band');
    expect(deckSide(low, (low?.topM ?? 0) + 10)).toBe('top');
    expect(deckSide(undefined, 10)).toBeNull();
  });

  it('tira as nuvens soltas quando a camada contínua fecha o céu e nunca desenha cirro solto', () => {
    expect(puffCover({ low: 0.5, mid: 0.4, high: 0.8 })).toEqual({ low: 0.5, mid: 0.4, high: 0 });
    expect(puffCover({ low: 1, mid: 1, high: 1 })).toEqual({ low: 0, mid: 0, high: 0 });
    expect(puffCover({ low: 0.9, mid: 0, high: 0 }).low).toBeLessThan(0.9);
  });

  it('chove embaixo da camada fechada, que toma o lugar das nuvens soltas, e não acima dela', () => {
    const storm = cloudDecksFor({ low: 1, mid: 0.95, high: 0.6 }, 1);
    expect(deckRainAbove(storm, 20)).toBeGreaterThan(0.9);
    expect(deckRainAbove(storm, 11_000)).toBe(0);
    expect(deckRainAbove(cloudDecksFor({ low: 0, mid: 0, high: 1 }), 20)).toBe(0);
  });
});

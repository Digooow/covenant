import { Effect } from '@babylonjs/core/Materials/effect';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector2 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { WORLD_WIND_HEIGHT } from '@covenant/shared';
import { FOLIAGE_PALETTES, createFoliageMaterial } from './world-foliage.material';
import {
  FOLIAGE_SHADER_NAME,
  PAINTED_TREE_LOOK,
  ensureFoliageShaderRegistered,
} from './world-foliage.shader';
import { GRASS_WIND, setRealWind } from './world-wind.model';

const VERTEX_KEY = `${FOLIAGE_SHADER_NAME}VertexShader`;
const FRAGMENT_KEY = `${FOLIAGE_SHADER_NAME}FragmentShader`;

describe('Foliage shader', () => {
  afterEach(() => {
    delete Effect.ShadersStore[VERTEX_KEY];
    delete Effect.ShadersStore[FRAGMENT_KEY];
  });

  it('registers the instanced vertex and the painted fragment shaders', () => {
    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[VERTEX_KEY]).toContain('#include<instancesDeclaration>');
    expect(Effect.ShadersStore[VERTEX_KEY]).toContain('#include<instancesVertex>');
    expect(Effect.ShadersStore[FRAGMENT_KEY]).toContain('gl_FragColor');
  });

  it('bakes the shadow lift gamma of the painted look into the fragment', () => {
    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[FRAGMENT_KEY]).toContain(
      `vec3(${PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA})`,
    );
  });

  it('keeps every plant whole up to the safe limit, with no fade band or screen dither', () => {
    ensureFoliageShaderRegistered();

    const vertex = Effect.ShadersStore[VERTEX_KEY];
    const fragment = Effect.ShadersStore[FRAGMENT_KEY];
    expect(vertex).toContain('if (dot(dFocus, dFocus) > fadeRange.y * fadeRange.y)');
    expect(vertex).not.toContain('instRoll');
    expect(vertex).toContain('gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    expect(fragment).not.toContain('vDistFade');
    const beforeSightStipple = (fragment ?? '').split('float sightStipple()')[0];
    expect(beforeSightStipple).not.toContain('gl_FragCoord');
  });

  it('stipples only the leaves between the camera and the hero and keeps the canopy from above', () => {
    ensureFoliageShaderRegistered();

    const fragment = Effect.ShadersStore[FRAGMENT_KEY];
    expect(fragment).toContain('sightKeep(seg) <= sightStipple()) discard');
    expect(fragment).toContain('smoothstep(9.0, 14.0, -seg.y)');
    expect(fragment).toContain('mix(mix(0.4, 1.0, beside), 1.0, overhead)');
    expect(fragment).not.toContain('__SIGHT_');
  });

  it('softens the leaf outline by coverage and keeps the hard cut without screen samples', () => {
    ensureFoliageShaderRegistered();

    const fragment = Effect.ShadersStore[FRAGMENT_KEY] ?? '';
    expect(fragment).toContain('#if defined(LEAF_COVERAGE) && !defined(OPAQUE_FAR)');
    expect(fragment).toContain('fwidth(leaf.a)');
    expect(fragment).toContain('if (leaf.a < alphaCutoff) discard;');
    expect(fragment.match(/clamp\(\w+, 0\.0, 1\.0\), cover\)/g)).toHaveLength(2);
  });

  it('works out the fog per vertex for leaves and trunks', () => {
    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[VERTEX_KEY]).toContain(
      'atmoFogTerms(worldPos.xyz, vFogKeep, vFogAdd)',
    );
    expect(Effect.ShadersStore[FRAGMENT_KEY]).not.toContain('atmoFogFlat');
  });

  it('binds global wind direction and strength with zero sway in calm for regular and card foliage', () => {
    ensureFoliageShaderRegistered();

    const vertex = Effect.ShadersStore[VERTEX_KEY] ?? '';
    expect(vertex).toContain('uniform vec2 windBend;');
    expect(vertex).toContain(
      `float windScale = clamp(windBendMag / ${GRASS_WIND.MAX_TIP_BEND_M}, 0.0, 1.0);`,
    );
    expect(vertex).toContain(
      `float treeFreq = ${WORLD_WIND_HEIGHT.TREE_BASE_FREQ_HZ} * sqrt(${WORLD_WIND_HEIGHT.TREE_REF_HEIGHT_M.toFixed(1)} / max(heightM, 1.0));`,
    );
    expect(vertex).toContain(
      `float trunkAmp = ${WORLD_WIND_HEIGHT.TREE_SWAY_SHARE} * heightM * windScale;`,
    );
    expect(vertex).toContain('if (windScale <= 0.0001)');
    expect(vertex).not.toContain('__GRASS_MAX_TIP_BEND__');
    expect(vertex).not.toContain('__TREE_');
    expect(vertex).not.toContain('float swayPhase = time * 0.8');
  });

  it('drives foliage windBend to zero in calm and scales along wind direction when blowing', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = createFoliageMaterial(scene, 'copa-vento', null, FOLIAGE_PALETTES.leaf, 10);

    setRealWind(scene, { dirX: 1, dirZ: 0, speedMps: 0 });
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(material['_vectors2']['windBend']).toEqual(new Vector2(0, 0));

    setRealWind(scene, { dirX: 0.6, dirZ: 0.8, speedMps: 6 });
    scene.onBeforeRenderObservable.notifyObservers(scene);
    const blowing = material['_vectors2']['windBend'];
    expect(blowing.x).toBeCloseTo(0.6 * GRASS_WIND.MAX_TIP_BEND_M * 0.5, 5);
    expect(blowing.y).toBeCloseTo(0.8 * GRASS_WIND.MAX_TIP_BEND_M * 0.5, 5);

    scene.dispose();
    engine.dispose();
  });

  it('keeps a shader that is already registered', () => {
    Effect.ShadersStore[VERTEX_KEY] = 'existing vertex';
    Effect.ShadersStore[FRAGMENT_KEY] = 'existing fragment';

    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[VERTEX_KEY]).toBe('existing vertex');
    expect(Effect.ShadersStore[FRAGMENT_KEY]).toBe('existing fragment');
  });

  it('keeps the painted look gentle enough to read as one tree', () => {
    expect(PAINTED_TREE_LOOK.WIND_SHARE).toBeLessThan(1);
    expect(PAINTED_TREE_LOOK.SHADE_FLOOR).toBeGreaterThan(0);
    expect(PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA).toBeLessThanOrEqual(1);
  });

  it('preserves foliage alpha coverage across mipmaps on both WebGPU and WebGL2', () => {
    ensureFoliageShaderRegistered();

    const fragment = Effect.ShadersStore[FRAGMENT_KEY] ?? '';
    expect(fragment).toContain('#if defined(CARDS) || defined(SHELL)');
    expect(fragment).not.toContain('defined(WEBGL2)');
    expect(fragment).toContain('leaf.a *= 1.0 + mip * 0.36;');
  });

  it('applies soft-toon shading, cool sky shadow tint, and pow-free Fresnel rim light', () => {
    ensureFoliageShaderRegistered();

    const fragment = Effect.ShadersStore[FRAGMENT_KEY] ?? '';
    expect(fragment).toContain('float softToon = mix(wrapSun, toonSun, 0.58);');
    expect(fragment).toContain('vec3(0.48, 0.62, 0.86)');
    expect(fragment).toContain('ndv * ndv * ndv');
    expect(fragment).not.toContain('pow(ndv');
  });
});

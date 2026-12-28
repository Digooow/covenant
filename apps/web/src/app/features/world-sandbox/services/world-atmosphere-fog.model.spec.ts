import { describe, expect, it } from 'vitest';
import type { AirVec3 } from './world-atmosphere-air.model';
import {
  ATMOSPHERE_FOG,
  type AtmosphereFogInput,
  atmosphereFogApply,
  atmosphereFogCamera,
  atmosphereFogUniforms,
  fogColumn,
  weatherShare,
} from './world-atmosphere-fog.model';
import { PLANET_CURVATURE } from './world-curvature.model';
import atmosphereShaders from './world-atmosphere-shaders.data.json';

const CLEAR: AtmosphereFogInput = {
  cameraHeightM: 2,
  sunDir: [0, 0.8, 0.6],
  moonDir: [0, -1, 0],
  moonPower: 0,
  weatherDensity: 0,
  weatherColor: [0.72, 0.75, 0.78],
};
const GREEN: AirVec3 = [0.2, 0.4, 0.15];

describe('perspectiva aérea pela atmosfera (MEL-69)', () => {
  it('integra a densidade média do ar entre duas alturas', () => {
    expect(fogColumn(0, 0, 1 / 2_500)).toBe(1);
    expect(fogColumn(3_000, 3_000.2, 1 / 2_500)).toBeCloseTo(Math.exp(-1.2), 6);
    expect(fogColumn(0, 5_000, 1 / 2_500)).toBeLessThan(1);
    expect(fogColumn(0, 5_000, 1 / 2_500)).toBeCloseTo(fogColumn(5_000, 0, 1 / 2_500), 9);
    expect(fogColumn(100, 900, 0)).toBe(1);
  });

  it('deixa perto nítido e o longe azulado com tempo limpo', () => {
    const uniforms = atmosphereFogUniforms(CLEAR);
    const camera = atmosphereFogCamera(0, 2, 0);
    const near = atmosphereFogApply(GREEN, camera, [0, 0, 30], uniforms);
    const far = atmosphereFogApply(GREEN, camera, [0, 0, 20_000], uniforms);
    expect(near[1]).toBeCloseTo(GREEN[1], 2);
    expect(far[2]).toBeGreaterThan(GREEN[2] + 0.2);
  });

  it('olhando de cima para baixo tem menos névoa que na mesma distância no chão', () => {
    const uniforms = atmosphereFogUniforms(CLEAR);
    const ground = atmosphereFogApply(GREEN, atmosphereFogCamera(0, 2, 0), [0, 0, 6_000], uniforms);
    const high = atmosphereFogApply(
      GREEN,
      atmosphereFogCamera(0, 6_000, 0),
      [0, 0, 0.5],
      atmosphereFogUniforms({ ...CLEAR, cameraHeightM: 6_000 }),
    );
    expect(Math.abs(high[1] - GREEN[1])).toBeLessThan(Math.abs(ground[1] - GREEN[1]));
  });

  it('esquenta o ar do lado do sol baixo', () => {
    const low = atmosphereFogUniforms({ ...CLEAR, sunDir: [0, 0.03, 0.999] });
    expect(low.inSun[0]).toBeGreaterThan(low.inAway[0]);
    expect(low.sun[3]).toBe(ATMOSPHERE_FOG.SUN_SHARPNESS);
  });

  it('com neblina do clima puxa a cor para o cinza e engrossa no chão', () => {
    expect(weatherShare(0)).toBe(0);
    expect(weatherShare(0.01)).toBeGreaterThan(0.9);
    const fog = atmosphereFogUniforms({ ...CLEAR, weatherDensity: 0.008 });
    expect(fog.extM[2]).toBeCloseTo(0.008, 9);
    expect(fog.inSun[0]).toBeCloseTo(CLEAR.weatherColor[0], 1);
    const seen = atmosphereFogApply(GREEN, atmosphereFogCamera(0, 2, 0), [0, 0, 400], fog);
    expect(seen[0]).toBeCloseTo(CLEAR.weatherColor[0], 1);
  });

  it('guarda o fator da curvatura e o horizonte azulado ao meio-dia', () => {
    expect(atmosphereFogCamera(1, 2, 3)).toEqual([1, 2, 3, PLANET_CURVATURE.INV_TWO_RADIUS]);
    const noon = atmosphereFogUniforms(CLEAR);
    expect(noon.inAway[2]).toBeGreaterThan(noon.inAway[0]);
  });

  it('à noite o ar distante fica escuro', () => {
    const night = atmosphereFogUniforms({ ...CLEAR, sunDir: [0, -0.5, 0.86] });
    expect(night.inSun[1]).toBeLessThan(0.1);
  });

  it('perto do horizonte o chão some na cor do ar, sem faixa verde-oliva (planeta de 60 km)', () => {
    const fog = atmosphereFogUniforms({
      cameraHeightM: 189,
      sunDir: [0, 0.57, 0.82],
      moonDir: [0, -1, 0],
      moonPower: 0,
      weatherDensity: 0,
      weatherColor: [0.6, 0.6, 0.6],
    });
    const camera = atmosphereFogCamera(0, 189, 0);
    const grass: [number, number, number] = [0.2, 0.25, 0.08];
    const near = atmosphereFogApply(grass, camera, [0, 30, 150], fog);
    const horizon = atmosphereFogApply(grass, camera, [0, 30, 4_760], fog);
    expect(near[2]).toBeLessThan(0.15);
    expect(horizon[2]).toBeGreaterThan(horizon[0]);
    expect(horizon[2]).toBeGreaterThan(0.5);
    const edge = atmosphereFogApply(grass, camera, [0, 30, 6_600], fog);
    expect(edge[2]).toBeGreaterThan(0.75);
  });

  it('deixa o cenário a poucos quilômetros visível e usa a altura da neblina do clima', () => {
    const clear = atmosphereFogUniforms(CLEAR);
    const blueAt3Km = Math.exp(-3_000 * ((clear.extR[2] ?? 0) + (clear.extM[0] ?? 0)));
    expect(blueAt3Km).toBeGreaterThan(0.55);
    expect(clear.extM[3]).toBeCloseTo(1 / ATMOSPHERE_FOG.WEATHER_SCALE_M, 12);
    const fog = atmosphereFogUniforms({ ...CLEAR, weatherDensity: 0.01, weatherScaleM: 150 });
    expect(fog.extM[3]).toBeCloseTo(1 / 150, 12);
  });

  it('usa no shader os mesmos números do véu da curva do planeta', () => {
    const glsl = atmosphereShaders.fogFunctions.join('\n');
    const wgsl = atmosphereShaders.fogFunctionsWgsl.join('\n');
    const tau = ATMOSPHERE_FOG.HORIZON_TAU.map((v) => v.toFixed(1)).join(', ');
    for (const source of [glsl, wgsl]) {
      expect(source).toContain(`max(h0, ${ATMOSPHERE_FOG.HORIZON_MIN_HEIGHT_M.toFixed(1)})`);
      expect(source).toContain(`smoothstep(${ATMOSPHERE_FOG.HORIZON_START}, 1.0, dist / horizonM)`);
      expect(source).toContain(tau);
    }
  });
});

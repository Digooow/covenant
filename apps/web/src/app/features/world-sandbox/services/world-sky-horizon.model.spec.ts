import { describe, expect, it } from 'vitest';
import { exposeSky, horizonDipRad, skyRadiance } from './world-atmosphere-air.model';
import { atmosphereFogUniforms } from './world-atmosphere-fog.model';
import {
  SKY_HORIZON,
  type SkyRgb,
  skyDomeColorAt,
  skyHorizonGlslConstants,
} from './world-sky-horizon.model';

const DEG = Math.PI / 180;
const OLIVE: SkyRgb = [0.2, 0.21, 0.12];

/** Tabela "estragada": cor lisa oliva até 15° acima do horizonte, como no PC do responsável. */
function badLut(heightM: number): (e: number) => SkyRgb {
  const horizon = horizonDipRad(heightM);
  return (e) => (e < horizon + 15 * DEG ? OLIVE : [0.35, 0.55 + 0.2 * Math.sin(e), 0.92]);
}

function realLut(heightM: number, sunDir: SkyRgb): (e: number) => SkyRgb {
  return (e) => exposeSky(skyRadiance(heightM, [0, Math.sin(e), Math.cos(e)], sunDir)) as SkyRgb;
}

/** Uma coluna de pixels do domo, de 40° abaixo a 60° acima, de 0,25° em 0,25°. */
function column(heightM: number, lut: (e: number) => SkyRgb, air: SkyRgb): SkyRgb[] {
  const rows: SkyRgb[] = [];
  for (let e = -40; e <= 60; e += 0.25) rows.push(skyDomeColorAt(e * DEG, heightM, lut, air));
  return rows;
}

function between(value: number, a: number, b: number): boolean {
  return value >= Math.min(a, b) - 1e-6 && value <= Math.max(a, b) + 1e-6;
}

describe('céu perto e abaixo do horizonte (sem faixa)', () => {
  it('gera as constantes do shader a partir do modelo', () => {
    expect(skyHorizonGlslConstants()).toContain(`HORIZON_BLEND_RAD = ${SKY_HORIZON.BLEND_RAD}`);
  });

  for (const heightM of [0, 200, 2000]) {
    it(`a ${heightM} m, abaixo do horizonte o céu é a cor do ar, e acima não aparece a cor da tabela de baixo`, () => {
      const air: SkyRgb = [0.71, 0.87, 0.94];
      const lut = badLut(Math.max(heightM, 1));
      const horizon = horizonDipRad(Math.max(heightM, 1)) + SKY_HORIZON.LIFT_RAD;
      const top = lut(horizon + SKY_HORIZON.BLEND_RAD);
      for (const [i, pixel] of column(heightM, lut, air).entries()) {
        const e = (-40 + i * 0.25) * DEG;
        if (e <= horizon) expect(pixel).toEqual(air);
        if (e > horizon + SKY_HORIZON.BLEND_RAD) continue;
        for (const c of [0, 1, 2] as const) expect(between(pixel[c], air[c], top[c])).toBe(true);
        expect(pixel).not.toEqual(OLIVE);
      }
    });
  }

  for (const [name, sunAltDeg] of [
    ['dia', 45],
    ['entardecer', 4],
    ['noite', -20],
  ] as const) {
    it(`com a atmosfera de verdade (${name}), a 0, 200 e 2000 m não há degrau escuro perto do horizonte`, () => {
      const a = sunAltDeg * DEG;
      const sun: SkyRgb = [0, Math.sin(a), Math.cos(a)];
      for (const heightM of [1, 200, 2000]) {
        const fog = atmosphereFogUniforms({
          cameraHeightM: heightM,
          sunDir: sun,
          moonDir: [0, -1, 0],
          moonPower: 0,
          weatherDensity: 0,
          weatherColor: [0.7, 0.7, 0.7],
        });
        const air: SkyRgb = [fog.inAway[0], fog.inAway[1], fog.inAway[2]];
        const lut = realLut(heightM, sun);
        const rows = column(heightM, lut, air);
        const horizon = horizonDipRad(heightM) + SKY_HORIZON.LIFT_RAD;
        const lum = (p: SkyRgb): number => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
        const top = lum(lut(horizon + SKY_HORIZON.BLEND_RAD));
        for (const [i, pixel] of rows.entries()) {
          const e = (-40 + i * 0.25) * DEG;
          if (e > horizon + SKY_HORIZON.BLEND_RAD) break;
          expect(between(lum(pixel), lum(air), top)).toBe(true);
        }
      }
    });
  }
});

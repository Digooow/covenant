import { curvatureDropAt } from './world-curvature.model';
import { waterSubdivisionsFor } from './world-terrain.mesh';

describe('World terrain mesh', () => {
  it('keeps the planet-curved water within a few centimetres of the curve between vertices', () => {
    const sizeM = 46_700;
    const subdivisions = waterSubdivisionsFor(sizeM, 80);
    const cellM = sizeM / subdivisions;
    // A corda entre dois vértices fica abaixo da curva em lado²/(8·raio) = queda(lado)/4.
    const sagM = curvatureDropAt(cellM) / 4;
    expect(subdivisions).toBeGreaterThan(80);
    expect(sagM).toBeLessThan(0.05);
    expect(waterSubdivisionsFor(420, 80)).toBe(80);
  });
});

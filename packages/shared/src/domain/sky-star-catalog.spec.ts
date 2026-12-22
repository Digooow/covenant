import { describe, expect, it } from 'vitest';
import { skyStarCatalog, skyStarsBrighterThan } from './sky-star-catalog';

describe('sky-star-catalog', () => {
  it('carrega as estrelas a olho nu da mais brilhante para a mais fraca', () => {
    const stars = skyStarCatalog();
    expect(stars.length).toBeGreaterThan(4_000);
    expect(stars[0]?.magnitude).toBeLessThan(-1);
    expect(stars.every((star) => star.raDeg >= 0 && star.raDeg < 360)).toBe(true);
  });

  it('põe Sírius na posição real', () => {
    const sirius = skyStarCatalog()[0];
    expect(sirius?.raDeg).toBeCloseTo(101.29, 0);
    expect(sirius?.decDeg).toBeCloseTo(-16.72, 0);
  });

  it('filtra pela magnitude limite', () => {
    expect(skyStarsBrighterThan(2).length).toBeLessThan(skyStarsBrighterThan(4).length);
  });
});

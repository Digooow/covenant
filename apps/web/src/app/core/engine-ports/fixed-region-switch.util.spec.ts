import { afterEach, describe, expect, it } from 'vitest';
import { readFixedRegionSwitch } from './fixed-region-switch.util';

describe('readFixedRegionSwitch', () => {
  afterEach(() => sessionStorage.clear());

  it('começa desligada e só liga com ?regiao=fixa', () => {
    expect(readFixedRegionSwitch('')).toBe(false);
    expect(readFixedRegionSwitch(undefined, null)).toBe(false);
    expect(readFixedRegionSwitch('?regiao=outra')).toBe(false);
    expect(readFixedRegionSwitch('?regiao=fixa&motor=webgpu')).toBe(true);
  });

  it('continua ligada na aba quando o endereço perde o parâmetro (conta, menu)', () => {
    readFixedRegionSwitch('?regiao=fixa');
    expect(readFixedRegionSwitch('')).toBe(true);
    expect(readFixedRegionSwitch('?motor=webgl2')).toBe(true);
  });

  it('desliga com ?regiao=normal e fica desligada', () => {
    readFixedRegionSwitch('?regiao=fixa');
    expect(readFixedRegionSwitch('?regiao=normal')).toBe(false);
    expect(readFixedRegionSwitch('')).toBe(false);
  });

  it('sem armazenamento vale o que está no endereço', () => {
    expect(readFixedRegionSwitch('?regiao=fixa', null)).toBe(true);
    expect(readFixedRegionSwitch('', null)).toBe(false);
  });
});

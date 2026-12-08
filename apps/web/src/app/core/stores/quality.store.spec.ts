import { isSoftwareWebGlRenderer } from './quality.store';

describe('isSoftwareWebGlRenderer', () => {
  it('flags software rasterizers so auto quality picks lite tier', () => {
    expect(isSoftwareWebGlRenderer('ANGLE (Google, SwiftShader Device, SwiftShader driver)')).toBe(
      true,
    );
    expect(isSoftwareWebGlRenderer('llvmpipe (LLVM 17.0.6, 256 bits)')).toBe(true);
    expect(isSoftwareWebGlRenderer('ANGLE (Microsoft Basic Render Driver)')).toBe(true);
  });

  it('keeps hardware GPUs and empty probes eligible for balanced or ultra tiers', () => {
    expect(isSoftwareWebGlRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)')).toBe(
      false,
    );
    expect(isSoftwareWebGlRenderer('Apple GPU')).toBe(false);
    expect(isSoftwareWebGlRenderer(null)).toBe(false);
    expect(isSoftwareWebGlRenderer('')).toBe(false);
  });
});

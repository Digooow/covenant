import { isIntegratedWebGlRenderer, isSoftwareWebGlRenderer } from './quality.store';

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

describe('isIntegratedWebGlRenderer', () => {
  it('flags integrated desktop and mobile GPUs so auto quality defaults to balanced', () => {
    expect(isIntegratedWebGlRenderer('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)')).toBe(
      true,
    );
    expect(isIntegratedWebGlRenderer('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)')).toBe(true);
    expect(isIntegratedWebGlRenderer('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)')).toBe(true);
    expect(isIntegratedWebGlRenderer('Adreno (TM) 642L')).toBe(true);
  });

  it('keeps discrete GPUs including Intel Arc eligible for ultra tier', () => {
    expect(
      isIntegratedWebGlRenderer(
        'ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics (0x0000E20B) Direct3D11)',
      ),
    ).toBe(false);
    expect(isIntegratedWebGlRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11)')).toBe(
      false,
    );
    expect(isIntegratedWebGlRenderer('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)')).toBe(false);
    expect(isIntegratedWebGlRenderer(null)).toBe(false);
  });
});

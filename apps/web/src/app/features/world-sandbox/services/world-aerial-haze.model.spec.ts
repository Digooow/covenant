import {
  AERIAL_HAZE,
  aerialHaze,
  altitudeHazeShare,
  clearAirDensity,
  clearHazeColor,
  hazeChanged,
} from './world-aerial-haze.model';

const CLEAR_SKY = { sunSin: 0.8, weatherDensity: 0, weatherColor: [0.7, 0.72, 0.75] } as const;

function transmissionAt(density: number, distanceM: number): number {
  return Math.exp(-density * distanceM);
}

describe('world-aerial-haze (perspectiva aérea, doc 37 §4)', () => {
  it('keeps the haze on with clear weather: 2% of contrast left at the clear visibility', () => {
    const haze = aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 0 });
    expect(haze.density).toBeCloseTo(clearAirDensity(), 12);
    expect(transmissionAt(haze.density, AERIAL_HAZE.CLEAR_VISIBILITY_M)).toBeCloseTo(
      AERIAL_HAZE.CONTRAST,
      6,
    );
  });

  it('thins the haze as the camera climbs, but never below the floor', () => {
    expect(altitudeHazeShare(0)).toBe(1);
    expect(altitudeHazeShare(1_000)).toBeLessThan(1);
    expect(altitudeHazeShare(1_000)).toBeGreaterThan(altitudeHazeShare(3_500));
    expect(altitudeHazeShare(50_000)).toBe(AERIAL_HAZE.MIN_ALTITUDE_SHARE);
  });

  it('lets real fog win and paints it with the weather gray', () => {
    const weatherDensity = clearAirDensity() * 20;
    const haze = aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 10, weatherDensity });
    expect(haze.density).toBe(weatherDensity);
    expect(haze.color).toEqual(CLEAR_SKY.weatherColor);
  });

  it('turns blue by day, warm with a low sun and dark at night', () => {
    const [dayR, , dayB] = clearHazeColor(0.9);
    const [lowR, , lowB] = clearHazeColor(0.04);
    const night = clearHazeColor(-0.6);
    expect(dayB).toBeGreaterThan(dayR);
    expect(lowR).toBeGreaterThan(lowB);
    expect(Math.max(...night)).toBeLessThan(0.12);
  });

  it('only asks to re-send when the haze really moved', () => {
    const first = aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 100 });
    expect(hazeChanged(null, first)).toBe(true);
    expect(hazeChanged(first, aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 100.5 }))).toBe(false);
    expect(hazeChanged(first, aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 900 }))).toBe(true);
    expect(hazeChanged(first, aerialHaze({ ...CLEAR_SKY, eyeAltitudeM: 100, sunSin: 0 }))).toBe(
      true,
    );
  });
});

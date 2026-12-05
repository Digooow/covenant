import type { AvatarLocomotion } from '@covenant/shared';

export interface ChibiPose {
  readonly bodyBobM: number;
  readonly limbSwingRad: number;
  readonly headTiltRad: number;
  readonly squashY: number;
}

const GAIT: Record<
  AvatarLocomotion,
  { readonly cadence: number; readonly swing: number; readonly bob: number }
> = {
  idle: { cadence: 1.6, swing: 0.04, bob: 0.012 },
  walk: { cadence: 7.5, swing: 0.55, bob: 0.03 },
  run: { cadence: 11.5, swing: 0.9, bob: 0.05 },
  jump: { cadence: 0, swing: 0.7, bob: 0 },
  fall: { cadence: 0, swing: 0.35, bob: 0 },
};

/** Pose procedural do placeholder chibi (sem rig): balanço de membros, bob e squash. */
export function computeChibiPose(
  locomotion: AvatarLocomotion,
  timeSec: number,
  reducedMotion: boolean,
): ChibiPose {
  const gait = GAIT[locomotion];
  const intensity = reducedMotion ? 0.35 : 1;
  const phase = timeSec * gait.cadence;
  if (locomotion === 'jump' || locomotion === 'fall') {
    return {
      bodyBobM: 0,
      limbSwingRad: gait.swing * intensity,
      headTiltRad: locomotion === 'jump' ? -0.12 * intensity : 0.08 * intensity,
      squashY: locomotion === 'jump' ? 1 + 0.06 * intensity : 1,
    };
  }
  const wave = Math.sin(phase);
  return {
    bodyBobM: Math.abs(wave) * gait.bob * intensity,
    limbSwingRad: wave * gait.swing * intensity,
    headTiltRad: Math.sin(phase * 0.5) * 0.04 * intensity,
    squashY: 1 - Math.abs(wave) * 0.025 * intensity,
  };
}

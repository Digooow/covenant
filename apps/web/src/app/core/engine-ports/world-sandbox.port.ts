import { InjectionToken } from '@angular/core';
import type {
  AvatarLocomotion,
  ChibiAppearance,
  HardwareTier,
  WorldVector3,
} from '@covenant/shared';

export interface LocalAvatarFrame {
  readonly position: WorldVector3;
  readonly velocity: WorldVector3;
  readonly yawRad: number;
  readonly locomotion: AvatarLocomotion;
}

export interface RemoteAvatarView {
  readonly accountId: string;
  readonly username: string;
  readonly position: WorldVector3;
  readonly yawRad: number;
  readonly locomotion: AvatarLocomotion;
}

export interface WorldSyncPort {
  readonly publishLocalFrame: (frame: LocalAvatarFrame, nowMs: number) => void;
  readonly sampleRemoteAvatars: (nowMs: number) => readonly RemoteAvatarView[];
  readonly consumeCorrection: () => WorldVector3 | null;
}

export interface WorldSandboxSceneOptions {
  readonly canvas: HTMLCanvasElement;
  readonly tier: HardwareTier;
  readonly reducedMotion: boolean;
  readonly appearance: ChibiAppearance;
  readonly sync: WorldSyncPort;
  readonly onContextLost: () => void;
}

export interface WorldSandboxSceneController {
  readonly setReducedMotion: (reduced: boolean) => void;
  readonly setAppearance: (appearance: ChibiAppearance) => void;
  readonly setAppearancePreview: (active: boolean) => void;
  readonly resetCamera: () => void;
  readonly resize: () => void;
  readonly dispose: () => void;
}

export type WorldSandboxMounter = (
  options: WorldSandboxSceneOptions,
) => Promise<WorldSandboxSceneController>;

export const WORLD_SANDBOX_MOUNTER = new InjectionToken<() => Promise<WorldSandboxMounter>>(
  'WORLD_SANDBOX_MOUNTER',
  {
    providedIn: 'root',
    factory: () => async () =>
      (await import('../../features/world-sandbox/services/world-sandbox.renderer'))
        .mountWorldSandboxScene,
  },
);

import { InjectionToken } from '@angular/core';
import type {
  AvatarLocomotion,
  CharacterAppearance,
  CharacterKitLook,
  HardwareTier,
  WorldMapId,
  WorldObjectChange,
  WorldPlanarPoint,
  WorldVector3,
} from '@covenant/shared';
import type {
  WorldGpuBreakdown,
  WorldPerfNetworkMetrics,
  WorldPerfSnapshot,
} from './world-perf.port';
import type { SkyLabSource } from './world-sky-lab.port';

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
  readonly appearance?: CharacterAppearance;
}

export interface WorldSyncPort {
  /**
   * Já se sabe onde o herói nasce: o servidor mandou o spawn (posição salva) ou
   * a sincronização caiu para o modo solo. A tela de carregamento espera isto.
   */
  readonly spawnSettled?: () => boolean;
  readonly publishLocalFrame: (frame: LocalAvatarFrame, nowMs: number) => void;
  readonly sampleRemoteAvatars: (nowMs: number) => readonly RemoteAvatarView[];
  readonly consumeCorrection: () => WorldVector3 | null;
  readonly consumeTeleport: () => WorldVector3 | null;
  readonly readNetworkMetrics?: () => WorldPerfNetworkMetrics;
}

/**
 * Para onde a câmera e o herói estão virados, em radianos a partir do norte (+z),
 * girando no sentido horário visto de cima (leste = +x = π/2).
 */
export interface WorldViewHeading {
  readonly cameraRad: number;
  readonly facingRad: number;
}

/** MEL-34: voo livre do criador (ADMIN/`dev:web`), lido pelo renderer a cada quadro. */
export interface FreeFlightState {
  readonly active: boolean;
  readonly noclip: boolean;
  readonly speedMultiplier: number;
  /** -1 desce, 0 mantém, 1 sobe. */
  readonly vertical: number;
}

export interface FreeFlightSource {
  readonly read: () => FreeFlightState;
}

export interface WorldMoveInputState {
  readonly forward: number;
  readonly right: number;
  readonly run: boolean;
  readonly jump: boolean;
}

export interface WorldMoveInputSource {
  readonly consume: () => WorldMoveInputState;
}

/** Etapas da tela de carregamento do mundo, na ordem em que aparecem. */
export type WorldLoadStageId =
  | 'physics'
  | 'hero'
  | 'nature'
  | 'position'
  | 'terrain'
  | 'colliders'
  | 'horizon'
  | 'scenery'
  | 'grass'
  | 'textures'
  | 'shaders';

/** Entrada no mundo ou viagem longa (teleporte, correção distante, voo mais rápido que o mapa). */
export type WorldLoadReason = 'entrada' | 'viagem';

export interface WorldLoadStageProgress {
  readonly id: WorldLoadStageId;
  readonly label: string;
  readonly done: number;
  readonly total: number;
}

export interface WorldLoadProgress {
  readonly reason: WorldLoadReason;
  /** `true` enquanto o jogo está segurado atrás da tela de carregamento. */
  readonly holding: boolean;
  /** 0 a 1: média das etapas. */
  readonly fraction: number;
  readonly stages: readonly WorldLoadStageProgress[];
  /** Tempo desde que a tela abriu (para mostrar e medir quanto o carregamento leva). */
  readonly elapsedMs?: number;
}

export interface WorldSandboxSceneOptions {
  readonly canvas: HTMLCanvasElement;
  readonly mapId: WorldMapId;
  readonly touchInput: WorldMoveInputSource;
  readonly tier: HardwareTier;
  readonly coarsePointer: boolean;
  readonly reducedMotion: boolean;
  readonly look: CharacterKitLook;
  readonly sync: WorldSyncPort;
  readonly onContextLost: () => void;
  readonly onAutoDowngrade?: () => void;
  readonly staminaMax: number;
  readonly onStaminaChange: (current: number, max: number) => void;
  readonly freeFlight?: FreeFlightSource;
  /** Hora e clima de teste do criador, só na tela dele. */
  readonly skyLab?: SkyLabSource;
  /** Progresso real da tela de carregamento (entrada e viagens longas). */
  readonly onLoadProgress?: (progress: WorldLoadProgress) => void;
}

/** Objetos fixos do servidor (`?regiao=fixa`): a árvore ao alcance e a mudança que chegou. */
export interface FixedWorldObjects {
  readonly insideRegion: () => boolean;
  readonly nearestTree: () => { readonly objectId: string } | null;
  readonly applyChange: (change: WorldObjectChange, serverNowMs: number) => void;
  /** Lê as mudanças de novo (a conexão caiu e voltou). */
  readonly resync: () => Promise<void>;
}

export interface WorldSandboxSceneController {
  readonly setReducedMotion: (reduced: boolean) => void;
  readonly setLook: (look: CharacterKitLook) => void;
  readonly resetCamera: () => void;
  readonly setStaminaMax: (max: number) => void;
  readonly resize: () => void;
  readonly setSuspended: (suspended: boolean) => void;
  readonly localPosition: () => WorldPlanarPoint | null;
  readonly localFeet?: () => WorldVector3 | null;
  /** Direção da câmera e do herói, lida a cada quadro pela bússola e pelo mapa. */
  readonly localHeading?: () => WorldViewHeading | null;
  readonly readPerfSnapshot?: () => WorldPerfSnapshot;
  readonly resetPerfSession?: () => void;
  readonly setPerfCapture?: (active: boolean) => void;
  readonly measureGpuBreakdown?: () => Promise<WorldGpuBreakdown | null>;
  /** Só com a região de objetos fixos ligada. */
  readonly fixedObjects?: FixedWorldObjects;
  readonly dispose: () => void;
}

export type WorldSandboxMounter = (
  options: WorldSandboxSceneOptions,
) => Promise<WorldSandboxSceneController>;

export const WORLD_SANDBOX_MOUNTER = new InjectionToken<() => Promise<WorldSandboxMounter>>(
  'WORLD_SANDBOX_MOUNTER',
);

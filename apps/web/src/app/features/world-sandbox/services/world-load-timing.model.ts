import type { WorldLoadStageId } from '../../../core/engine-ports/world-sandbox.port';
import type { WorldLoadCount } from './world-load-gate.model';

/** Quando cada etapa ficou pronta, contado desde que a tela de carregamento abriu. */
export interface WorldLoadTimes {
  startedAtMs: number;
  readonly doneAtMs: Map<WorldLoadStageId, number>;
}

export function createLoadTimes(startedAtMs: number): WorldLoadTimes {
  return { startedAtMs, doneAtMs: new Map() };
}

export function restartLoadTimes(times: WorldLoadTimes, startedAtMs: number): void {
  times.startedAtMs = startedAtMs;
  times.doneAtMs.clear();
}

/** Marca a primeira vez que cada etapa fica pronta (uma etapa que volta atrás não reconta). */
export function recordStageTimes(
  times: WorldLoadTimes,
  counts: Readonly<Partial<Record<WorldLoadStageId, WorldLoadCount>>>,
  nowMs: number,
): void {
  for (const [id, count] of Object.entries(counts) as [WorldLoadStageId, WorldLoadCount][]) {
    if (count.done >= count.total && !times.doneAtMs.has(id)) times.doneAtMs.set(id, nowMs);
  }
}

function seconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1).replace('.', ',')} s`;
}

/**
 * Uma linha para o console: quanto a tela levou e quando cada etapa ficou pronta,
 * na ordem em que terminaram, para saber o que segura a entrada no PC de quem joga.
 */
export function describeLoadTimes(
  times: WorldLoadTimes,
  labels: Readonly<Record<WorldLoadStageId, string>>,
  endMs: number,
): string {
  const stages = [...times.doneAtMs.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([id, at]) => `${labels[id]} ${seconds(at - times.startedAtMs)}`);
  return `em ${seconds(endMs - times.startedAtMs)}: ${stages.join(' · ')}`;
}

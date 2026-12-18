import type { Namespace, Server } from 'socket.io';
import type { SessionRevocation } from '../auth/session-revocation.notifier';

export function buildAccountRoom(accountId: string): string {
  return `account:${accountId}`;
}

export function buildFamilyRoom(familyId: string): string {
  return `family:${familyId}`;
}

/**
 * Derruba os sockets do mundo cuja sessão acabou de ser revogada. Usa salas,
 * então com o Redis adapter vale para todas as réplicas.
 */
export function dropRevokedWorldSockets(
  server: Pick<Server | Namespace, 'in'>,
  revocation: SessionRevocation,
): void {
  switch (revocation.kind) {
    case 'account':
      server.in(buildAccountRoom(revocation.accountId)).disconnectSockets(true);
      return;
    case 'family':
      server.in(buildFamilyRoom(revocation.familyId)).disconnectSockets(true);
      return;
    case 'other-families':
      server
        .in(buildAccountRoom(revocation.accountId))
        .except(buildFamilyRoom(revocation.keepFamilyId))
        .disconnectSockets(true);
  }
}

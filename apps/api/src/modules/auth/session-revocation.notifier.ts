import { Injectable } from '@nestjs/common';

/**
 * Sessões encerradas no Redis. Quem mantém conexões longas (o WebSocket do
 * mundo) escuta isto para derrubá-las, porque a sessão só é conferida no
 * handshake.
 */
export type SessionRevocation =
  | { readonly kind: 'account'; readonly accountId: string }
  | {
      readonly kind: 'family';
      readonly accountId: string;
      readonly familyId: string;
    }
  | {
      readonly kind: 'other-families';
      readonly accountId: string;
      readonly keepFamilyId: string;
    };

export type SessionRevocationListener = (revocation: SessionRevocation) => void;

@Injectable()
export class SessionRevocationNotifier {
  private readonly listeners = new Set<SessionRevocationListener>();

  subscribe(listener: SessionRevocationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(revocation: SessionRevocation): void {
    for (const listener of this.listeners) {
      listener(revocation);
    }
  }
}

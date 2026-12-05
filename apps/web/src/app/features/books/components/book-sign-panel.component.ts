import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { type CharacterSheet } from '@covenant/shared';
import { catchError, map, of } from 'rxjs';
import { CharacterApiClient } from '../../character-studio/services/character-api.client';

const SIGNABLE_CHARACTERS_LIMIT = 20;

@Component({
  selector: 'cov-book-sign-panel',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './book-sign-panel.component.html',
  styleUrl: './book-sign-panel.component.scss',
})
export class BookSignPanelComponent {
  readonly busy = input(false);
  readonly signRequested = output<string>();

  private readonly characterApi = inject(CharacterApiClient);
  private readonly pickedId = signal<string | null>(null);

  readonly characters = toSignal(
    this.characterApi.listCharacters(SIGNABLE_CHARACTERS_LIMIT, 0).pipe(
      map((page): readonly CharacterSheet[] => page.items),
      catchError(() => of(null)),
    ),
  );
  readonly selectedId = computed(() => this.pickedId() ?? this.characters()?.[0]?.id ?? null);

  pick(event: Event): void {
    this.pickedId.set((event.target as HTMLSelectElement).value);
  }

  confirm(): void {
    const characterId = this.selectedId();
    if (characterId) {
      this.signRequested.emit(characterId);
    }
  }
}

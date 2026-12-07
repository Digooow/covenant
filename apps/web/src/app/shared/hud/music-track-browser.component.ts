import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import {
  MUSIC_ENERGY_TIER_LABELS,
  MUSIC_TRACK_GROUPS,
  type MusicCategory,
  type MusicPool,
  type MusicTrackId,
  type MusicTrackSpec,
  type PlayerMusicPreferences,
} from '@covenant/shared';

@Component({
  selector: 'cov-music-track-browser',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './music-track-browser.component.html',
  styleUrl: './music-track-browser.component.scss',
})
export class MusicTrackBrowserComponent {
  readonly pool = input.required<MusicPool>();
  readonly activeTrackId = input.required<MusicTrackId>();
  readonly preferences = input.required<PlayerMusicPreferences>();
  readonly audioDisabled = input<boolean>(false);

  readonly toggleTrackAllowed = output<{
    readonly trackId: MusicTrackId;
    readonly allowed: boolean;
  }>();
  readonly pinTrack = output<MusicTrackId | null>();
  readonly previewTrack = output<MusicTrackId>();
  readonly resetFiltersRequested = output<void>();

  readonly selectedCategory = signal<MusicCategory | 'all'>('all');

  readonly categoryGroups = computed(() =>
    MUSIC_TRACK_GROUPS.filter((group) => group.pool === this.pool()),
  );

  readonly excludedSet = computed(() => new Set(this.preferences()[this.pool()].excludedTrackIds));

  readonly pinnedTrackId = computed(() => this.preferences()[this.pool()].pinnedTrackId);

  readonly visibleGroups = computed(() => {
    const selectedCat = this.selectedCategory();
    const prefs = this.preferences();
    const isChilling = this.pool() === 'chilling';
    const focus = prefs.chillingFocus;

    return this.categoryGroups()
      .filter((group) => selectedCat === 'all' || group.category === selectedCat)
      .map((group) => ({
        ...group,
        subcategories: group.subcategories
          .map((sub) => ({
            ...sub,
            tracks:
              isChilling && focus !== 'all'
                ? sub.tracks.filter((track) => track.energyTier === focus)
                : sub.tracks,
          }))
          .filter((sub) => sub.tracks.length > 0),
      }))
      .filter((group) => group.subcategories.length > 0);
  });

  selectCategory(category: MusicCategory | 'all'): void {
    this.selectedCategory.set(category);
  }

  resetAllFilters(): void {
    this.selectedCategory.set('all');
    this.resetFiltersRequested.emit();
  }

  isAllowed(trackId: MusicTrackId): boolean {
    return !this.excludedSet().has(trackId);
  }

  isPinned(trackId: MusicTrackId): boolean {
    return this.pinnedTrackId() === trackId;
  }

  energyLabel(track: MusicTrackSpec): string {
    return MUSIC_ENERGY_TIER_LABELS[track.energyTier];
  }
}

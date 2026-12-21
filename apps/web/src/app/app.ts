import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ApiCreditsStore } from './core/stores/api-credits.store';
import { AuthStore } from './core/stores/auth.store';
import { GameAudioDirectorStore } from './core/stores/game-audio-director.store';
import { PrivacyConsentStore } from './core/stores/privacy-consent.store';
import { SystemStatusStore } from './core/stores/system-status.store';
import { WorldTickerStore } from './core/stores/world-ticker.store';
import {
  WorldSessionStore,
  isWorldGameUrl,
  normalizeRoutePath,
} from './core/stores/world-session.store';
import {
  CovMainLandmarkDirective,
  MainLandmarkFocusService,
} from './shared/directives/main-heading.directive';
import { ApiCreditsDialogComponent } from './shared/hud/api-credits-dialog.component';
import { CenariosBackdropComponent } from './shared/hud/cenarios-backdrop.component';
import { HudTopbarComponent } from './shared/hud/hud-topbar.component';
import { MusicPlayerDialogComponent } from './shared/hud/music-player-dialog.component';
import { PrivacyConsentDialogComponent } from './shared/hud/privacy-consent-dialog.component';
import { PrivacyNoticeBannerComponent } from './shared/hud/privacy-notice-banner.component';
import { SecuritySettingsDialogComponent } from './shared/hud/security-settings-dialog.component';
import { VisitorLockDialogComponent } from './shared/hud/visitor-lock-dialog.component';
import { WorldSessionDockComponent } from './shared/hud/world-session-dock.component';

@Component({
  selector: 'cov-root',
  imports: [
    RouterLink,
    RouterOutlet,
    ApiCreditsDialogComponent,
    CenariosBackdropComponent,
    HudTopbarComponent,
    MusicPlayerDialogComponent,
    PrivacyNoticeBannerComponent,
    PrivacyConsentDialogComponent,
    VisitorLockDialogComponent,
    SecuritySettingsDialogComponent,
    CovMainLandmarkDirective,
    WorldSessionDockComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  readonly apiCredits = inject(ApiCreditsStore);
  readonly auth = inject(AuthStore);
  readonly privacy = inject(PrivacyConsentStore);
  readonly worldSession = inject(WorldSessionStore);
  private readonly router = inject(Router);
  private readonly systemStatus = inject(SystemStatusStore);
  private readonly ticker = inject(WorldTickerStore);
  readonly audioDirector = inject(GameAudioDirectorStore);
  private readonly mainLandmark = inject(MainLandmarkFocusService);

  private readonly currentUrl = signal(this.router.url);
  readonly isTitleScreen = computed(() => normalizeRoutePath(this.currentUrl()) === '/');
  readonly isCharacterStudio = computed(() => {
    const cleanUrl = normalizeRoutePath(this.currentUrl());
    return cleanUrl === '/personagem' || cleanUrl.startsWith('/personagem/');
  });
  readonly isWorldGame = computed(() => isWorldGameUrl(this.currentUrl()));
  readonly isFullscreenStage = computed(() => this.isCharacterStudio() || this.isWorldGame());
  readonly hideTopbar = computed(() => this.isTitleScreen() || this.isFullscreenStage());
  readonly showFooter = computed(() => this.isTitleScreen() && !this.isFullscreenStage());

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
      });
    effect(() => {
      const authenticated = this.auth.isAuthenticated();
      untracked(() => (authenticated ? this.ticker.connect() : this.ticker.disconnect()));
    });
  }

  jumpToMainContent(event: Event): void {
    event.preventDefault();
    this.mainLandmark.focusMainHeading();
  }

  ngOnInit(): void {
    this.systemStatus.refresh();
    void this.auth.restoreInitialSession();
  }
}

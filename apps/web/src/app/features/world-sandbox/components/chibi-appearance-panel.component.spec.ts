import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CHARACTER_HAIR_STYLES, type CharacterSheet } from '@covenant/shared';
import { resetBrowserPreferencesState } from '../../../testing/test-fixtures.spec-helper';
import { ActiveCharacterStore } from '../../../core/stores/active-character.store';
import { ChibiAppearanceStore } from '../../../core/stores/chibi-appearance.store';
import {
  CHIBI_APPEARANCE_SECTIONS,
  ChibiAppearancePanelComponent,
} from './chibi-appearance-panel.component';

describe('ChibiAppearancePanelComponent', () => {
  beforeEach(() => {
    resetBrowserPreferencesState();
    TestBed.configureTestingModule({
      imports: [ChibiAppearancePanelComponent],
      providers: [
        {
          provide: ActiveCharacterStore,
          useValue: { activeCharacter: signal<CharacterSheet | null>(null) },
        },
      ],
    });
  });

  afterEach(() => resetBrowserPreferencesState());

  it('lists every customization slot', () => {
    expect(CHIBI_APPEARANCE_SECTIONS.map((section) => section.key)).toEqual([
      'faceStyle',
      'hairStyle',
      'skinTone',
      'hairColor',
      'eyeColor',
      'outfitColor',
    ]);
    const hair = CHIBI_APPEARANCE_SECTIONS.find((section) => section.key === 'hairStyle');
    expect(hair?.options).toHaveLength(CHARACTER_HAIR_STYLES.length);
  });

  it('opens the panel and applies chip and swatch choices', () => {
    const fixture = TestBed.createComponent(ChibiAppearancePanelComponent);
    const emitted: boolean[] = [];
    fixture.componentInstance.openChange.subscribe((open) => emitted.push(open));
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const toggle = host.querySelector<HTMLButtonElement>('.appearance-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    toggle?.click();
    fixture.detectChanges();
    expect(host.querySelector('#chibi-appearance-panel')).not.toBeNull();
    expect(emitted).toEqual([true]);

    const braid = Array.from(host.querySelectorAll<HTMLButtonElement>('.cov-chip')).find(
      (button) => button.textContent?.trim() === 'Trança',
    );
    braid?.click();
    const ebony = host.querySelector<HTMLButtonElement>('[aria-label="Pele: Ébano"]');
    ebony?.click();
    fixture.detectChanges();

    const store = TestBed.inject(ChibiAppearanceStore);
    expect(store.appearance().hairStyle).toBe('braid');
    expect(store.appearance().skinTone).toBe('ebony');
    expect(ebony?.getAttribute('aria-pressed')).toBe('true');

    host.querySelector<HTMLButtonElement>('.appearance-panel__reset')?.click();
    fixture.detectChanges();
    expect(store.hasLocalChoice()).toBe(false);
  });
});

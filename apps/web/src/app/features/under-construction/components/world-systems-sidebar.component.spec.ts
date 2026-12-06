import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HudLayoutStore } from '../../../core/stores/hud-layout.store';
import { resetBrowserPreferencesState } from '../../../testing/test-fixtures.spec-helper';
import { WorldSystemsSidebarComponent } from './world-systems-sidebar.component';

describe('WorldSystemsSidebarComponent', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [WorldSystemsSidebarComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('inicia recolhida, abre no hover, recolhe ao sair e respeita o pin', () => {
    const fixture = TestBed.createComponent(WorldSystemsSidebarComponent);
    fixture.detectChanges();
    const aside = fixture.nativeElement.querySelector('.wss') as HTMLElement;
    expect(aside.classList.contains('is-expanded')).toBe(false);

    aside.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(aside.classList.contains('is-expanded')).toBe(true);

    aside.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(aside.classList.contains('is-expanded')).toBe(false);

    (fixture.nativeElement.querySelector('.wss__pin') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(aside.classList.contains('is-expanded')).toBe(true);
    expect(fixture.nativeElement.querySelector('.wss__pin').textContent).toContain('Fixada');
  });

  it('lista os sistemas, navega para Personagem e avisa sistemas em construção', () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(WorldSystemsSidebarComponent);
    fixture.detectChanges();

    const items = Array.from(
      fixture.nativeElement.querySelectorAll('.wss__item'),
    ) as HTMLButtonElement[];
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      'Personagem & Atributos',
      'Inventário',
      'Mapa',
      'Missões',
      'Amigos',
      'Guilda',
      'Configurações',
    ]);

    items[0]?.click();
    expect(navigate).toHaveBeenCalledWith('/personagem');

    items[1]?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.wss__notice').textContent).toContain(
      'Inventário: em construção',
    );

    const layout = TestBed.inject(HudLayoutStore);
    const beforeSeq = layout.settingsOpenSequence();
    items[6]?.click();
    fixture.detectChanges();
    expect(layout.settingsOpenSequence()).toBe(beforeSeq + 1);
  });
});

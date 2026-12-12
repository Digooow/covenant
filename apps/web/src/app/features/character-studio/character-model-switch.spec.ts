import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { createCharacterSheetFixture } from '../../testing/test-fixtures.spec-helper';
import { CharacterModelSwitchComponent } from './components/character-model-switch.component';
import {
  CharacterModelSwitchStore,
  KIT_MODEL_KEY,
  appearanceForModel,
  currentModelChoice,
} from './services/character-model-switch.store';

describe('CharacterModelSwitch', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterModelSwitchComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('monta a aparência do herói com o corpo dele e volta ao kit sem herói', () => {
    const sheet = createCharacterSheetFixture();
    const asHero = appearanceForModel({ ...sheet.appearance, bodyModel: 'male' }, 'mulher-a');
    expect(asHero.heroModel).toBe('mulher-a');
    expect(asHero.bodyModel).toBe('female');
    expect(asHero.outfitStyle).toBe('original');
    expect(currentModelChoice(asHero)).toBe('mulher-a');

    const asKit = appearanceForModel(asHero, KIT_MODEL_KEY);
    expect(asKit.heroModel).toBeNull();
    expect(asKit.bodyModel).toBe('female');
    expect(asKit.outfitStyle).toBe('tunic');
    expect(currentModelChoice(asKit)).toBe(KIT_MODEL_KEY);
  });

  it('salva a troca pelo PATCH, atualiza o elenco e mostra o retorno', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const roster = TestBed.inject(ActiveCharacterStore);
    const sheet = createCharacterSheetFixture();
    const upsertSpy = vi.spyOn(roster, 'upsert');
    const selectSpy = vi.spyOn(roster, 'select');

    const fixture = TestBed.createComponent(CharacterModelSwitchComponent);
    fixture.componentRef.setInput('character', sheet);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const buttons = Array.from(compiled.querySelectorAll('button'));
    expect(buttons.map((btn) => btn.textContent?.trim())).toEqual([
      'Personalizável',
      'Homem A',
      'Mulher A',
      'Aventureiro A',
    ]);
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');

    buttons[0]?.click();
    httpMock.expectNone(`/api/v1/characters/${sheet.id}/appearance`);

    buttons[1]?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('button[disabled]')).not.toBeNull();

    const req = httpMock.expectOne(`/api/v1/characters/${sheet.id}/appearance`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body.appearance.heroModel).toBe('homem-a');
    expect(req.request.body.appearance.bodyModel).toBe('male');
    const updated = createCharacterSheetFixture({
      appearance: { ...sheet.appearance, heroModel: 'homem-a', bodyModel: 'male' },
    });
    req.flush(updated);
    fixture.componentRef.setInput('character', updated);
    fixture.detectChanges();

    expect(upsertSpy).toHaveBeenCalledWith(updated);
    expect(selectSpy).toHaveBeenCalledWith(updated.id);
    expect(compiled.querySelector('.model-switch__feedback')?.textContent).toContain('Modelo de');
    expect(compiled.querySelector('button[aria-pressed="true"]')?.textContent?.trim()).toBe(
      'Homem A',
    );
  });

  it('mostra o erro da API e libera os botões', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CharacterModelSwitchStore);
    const sheet = createCharacterSheetFixture();

    store.switchModel(sheet, 'mulher-a');
    httpMock
      .expectOne(`/api/v1/characters/${sheet.id}/appearance`)
      .flush(
        { message: 'Personagem não encontrado para esta conta.' },
        { status: 404, statusText: 'Not Found' },
      );

    expect(store.pending()).toBeNull();
    expect(store.feedback()).toEqual({
      tone: 'error',
      message: 'Personagem não encontrado para esta conta.',
    });
  });
});

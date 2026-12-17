import { TestBed } from '@angular/core/testing';
import { ApiCreditsStore } from './api-credits.store';

describe('ApiCreditsStore', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('começa com o diálogo de créditos fechado', () => {
    const store = TestBed.inject(ApiCreditsStore);

    expect(store.dialogOpen()).toBe(false);
  });

  it('abre e fecha o diálogo, e repetir a ação não muda o estado', () => {
    const store = TestBed.inject(ApiCreditsStore);

    store.openDialog();
    store.openDialog();
    expect(store.dialogOpen()).toBe(true);

    store.closeDialog();
    store.closeDialog();
    expect(store.dialogOpen()).toBe(false);
  });
});

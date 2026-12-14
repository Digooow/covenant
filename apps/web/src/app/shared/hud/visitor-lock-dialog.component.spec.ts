import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthStore } from '../../core/stores/auth.store';
import { VisitorLockDialogComponent } from './visitor-lock-dialog.component';

describe('VisitorLockDialogComponent', () => {
  it('does not re-run the dialog open effect or reset mode when typing in the email signal', () => {
    TestBed.configureTestingModule({
      imports: [VisitorLockDialogComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });

    const fixture = TestBed.createComponent(VisitorLockDialogComponent);
    const component = fixture.componentInstance;
    const auth = TestBed.inject(AuthStore);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement & {
      open: boolean;
      showModal?: () => void;
    };
    const showModalSpy = vi.fn(() => {
      dialog.open = true;
    });
    dialog.showModal = showModalSpy;

    auth.requestAccountAccess('Entrar', 'Faça login para continuar.', undefined, 'login');
    fixture.detectChanges();

    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(component.mode()).toBe('login');

    component.switchMode('register');
    component.email.set('hero@covenant.test');
    fixture.detectChanges();

    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(component.mode()).toBe('register');
    expect(component.email()).toBe('hero@covenant.test');
  });
});

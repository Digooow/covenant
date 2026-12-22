import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthStore } from '../../core/stores/auth.store';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';
import { SecurityIamStore } from '../../core/stores/security-iam.store';
import { SecuritySettingsDialogComponent } from './security-settings-dialog.component';

function setup() {
  const deleteAccount = vi.fn(() => Promise.resolve());
  TestBed.configureTestingModule({
    imports: [SecuritySettingsDialogComponent],
    providers: [
      { provide: AuthStore, useValue: { securityModalOpen: signal(false) } },
      { provide: SecurityIamStore, useValue: { deleteAccount, closeDialog: vi.fn() } },
      { provide: PrivacyConsentStore, useValue: { openDialog: vi.fn() } },
    ],
  });
  TestBed.overrideTemplate(SecuritySettingsDialogComponent, '');
  const fixture = TestBed.createComponent(SecuritySettingsDialogComponent);
  fixture.detectChanges();
  return { component: fixture.componentInstance, deleteAccount };
}

function typeInto(
  component: SecuritySettingsDialogComponent,
  field: 'confirmUsername' | 'password' | 'totpCode',
  value: string,
): void {
  component.onDeleteFieldChange(field, { target: { value } } as unknown as Event);
}

describe('SecuritySettingsDialogComponent — exclusão de conta', () => {
  it('envia o nome de jogador e a senha digitados para a exclusão', () => {
    const { component, deleteAccount } = setup();
    component.requestDeleteAccount();
    typeInto(component, 'confirmUsername', 'kael');
    typeInto(component, 'password', 'Password1234!');

    component.confirmDeleteAccount(new Event('submit'));

    expect(deleteAccount).toHaveBeenCalledWith({
      confirmUsername: 'kael',
      password: 'Password1234!',
    });
  });

  it('manda só o código do autenticador quando a conta não usa senha', () => {
    const { component, deleteAccount } = setup();
    typeInto(component, 'confirmUsername', 'kael');
    typeInto(component, 'totpCode', ' 123456 ');

    component.confirmDeleteAccount(new Event('submit'));

    expect(deleteAccount).toHaveBeenCalledWith({ confirmUsername: 'kael', totpCode: '123456' });
  });

  it('não chama a API sem o nome de jogador', () => {
    const { component, deleteAccount } = setup();
    typeInto(component, 'password', 'Password1234!');

    component.confirmDeleteAccount(new Event('submit'));

    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('limpa o formulário ao cancelar', () => {
    const { component } = setup();
    typeInto(component, 'confirmUsername', 'kael');

    component.cancelDeleteAccount();

    expect(component.deleteForm().confirmUsername).toBe('');
    expect(component.confirmingDelete()).toBe(false);
  });
});

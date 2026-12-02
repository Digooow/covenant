import { Directive, HostBinding, HostListener, inject, input } from '@angular/core';
import { AuthStore } from '../../core/stores/auth.store';

@Directive({
  selector: '[covRequiresAccount]',
})
export class RequiresAccountDirective {
  private readonly auth = inject(AuthStore);

  readonly covRequiresAccount = input.required<string>();
  readonly lockedDescription = input<string>(
    'Recurso exclusivo para contas Covenant autenticadas no servidor.',
  );
  readonly lockedRoute = input<string | undefined>(undefined);

  @HostBinding('attr.aria-disabled')
  get ariaDisabled(): 'true' | null {
    return this.auth.canAccessProtectedFeatures() ? null : 'true';
  }

  @HostBinding('class.is-account-locked')
  get isLocked(): boolean {
    return !this.auth.canAccessProtectedFeatures();
  }

  @HostListener('click', ['$event'])
  onClick(event: Event): void {
    if (this.auth.canAccessProtectedFeatures()) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    this.auth.requestAccountAccess(
      this.covRequiresAccount(),
      this.lockedDescription(),
      this.lockedRoute(),
    );
  }
}

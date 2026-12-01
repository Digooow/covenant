import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';
import {
  UNDER_CONSTRUCTION_MODULES,
  UNDER_CONSTRUCTION_TABS,
  type UnderConstructionModuleConfig,
  type UnderConstructionModuleId,
} from './under-construction.data';

function resolveModuleId(raw: unknown): UnderConstructionModuleId {
  return raw === 'combat' ? 'combat' : 'world';
}

@Component({
  selector: 'cov-under-construction',
  imports: [
    RouterLink,
    RequiresAccountDirective,
    CovMainHeadingDirective,
    CovenantCrestMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './under-construction.component.html',
  styleUrl: './under-construction.component.scss',
})
export class UnderConstructionComponent {
  readonly auth = inject(AuthStore);
  private readonly route = inject(ActivatedRoute);

  private readonly routeData = toSignal(this.route.data, {
    initialValue: this.route.snapshot.data,
  });

  readonly tabs = UNDER_CONSTRUCTION_TABS;

  readonly module = computed<UnderConstructionModuleConfig>(
    () => UNDER_CONSTRUCTION_MODULES[resolveModuleId(this.routeData()['moduleId'])],
  );
}

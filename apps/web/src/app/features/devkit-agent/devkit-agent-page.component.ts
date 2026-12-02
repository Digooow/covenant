import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { DevkitChatPanelComponent } from './components/devkit-chat-panel.component';
import { DevkitThreadSidebarComponent } from './components/devkit-thread-sidebar.component';
import { DevkitAgentStore } from './services/devkit-agent.store';

@Component({
  selector: 'cov-devkit-agent-page',
  imports: [CovMainHeadingDirective, DevkitThreadSidebarComponent, DevkitChatPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './devkit-agent-page.component.html',
  styleUrl: './devkit-agent-page.component.scss',
})
export class DevkitAgentPageComponent {
  readonly store = inject(DevkitAgentStore);
  readonly auth = inject(AuthStore);

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        this.store.loadWorkspace();
      }
    });
  }

  requestAccountLogin(): void {
    this.auth.requestAccountAccess(
      'Assistente Devkit MCP',
      'Entre ou crie sua conta Covenant para executar agentes LangGraph/Gemini com persistência no PostgreSQL.',
      '/devkit',
    );
  }
}

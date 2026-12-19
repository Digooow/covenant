import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import type {
  DevkitAgentCatalogResponse,
  DevkitAgentThreadDetail,
  DevkitPreferredTool,
} from '@covenant/shared';
import { DEVKIT_STARTER_PROMPTS } from '../services/devkit-starter-prompts';

@Component({
  selector: 'cov-devkit-chat-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './devkit-chat-panel.component.html',
  styleUrl: './devkit-chat-panel.component.scss',
})
export class DevkitChatPanelComponent {
  readonly catalog = input.required<DevkitAgentCatalogResponse>();
  readonly activeThread = input<DevkitAgentThreadDetail | null>(null);
  readonly mutating = input(false);
  readonly mutationError = input<string | null>(null);
  readonly aiConsentAccepted = input(false);

  readonly consentChanged = output<boolean>();
  readonly promptSubmitted = output<{
    readonly prompt: string;
    readonly preferredTool: DevkitPreferredTool;
  }>();
  readonly approvalResolved = output<{
    readonly approved: boolean;
    readonly note: string;
  }>();

  readonly starterPrompts = DEVKIT_STARTER_PROMPTS;
  readonly promptText = signal('');
  readonly preferredTool = signal<DevkitPreferredTool>('auto');
  readonly approvalNote = signal('');

  onConsentToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.consentChanged.emit(checked);
  }

  onPromptChange(event: Event): void {
    this.promptText.set((event.target as HTMLTextAreaElement).value);
  }

  onToolChange(event: Event): void {
    this.preferredTool.set((event.target as HTMLSelectElement).value as DevkitPreferredTool);
  }

  onApprovalNoteChange(event: Event): void {
    this.approvalNote.set((event.target as HTMLInputElement).value);
  }

  applyStarter(tool: DevkitPreferredTool, prompt: string): void {
    this.preferredTool.set(tool);
    this.promptText.set(prompt);
  }

  submitPrompt(event: Event): void {
    event.preventDefault();
    const clean = this.promptText().trim();
    if (clean.length < 2 || this.mutating()) {
      return;
    }
    this.promptSubmitted.emit({
      prompt: clean,
      preferredTool: this.preferredTool(),
    });
    if (this.aiConsentAccepted()) {
      this.promptText.set('');
    }
  }

  resolveApproval(approved: boolean): void {
    if (this.mutating()) {
      return;
    }
    const note = this.approvalNote().trim();
    this.approvalResolved.emit({ approved, note });
    if (this.aiConsentAccepted()) {
      this.approvalNote.set('');
    }
  }

  formatArgsPreview(args: Record<string, unknown>): string {
    return JSON.stringify(args, null, 2);
  }
}

import { TestBed } from '@angular/core/testing';
import { WorldSessionStore } from '../../core/stores/world-session.store';
import { WorldSessionDockComponent } from './world-session-dock.component';

describe('WorldSessionDockComponent', () => {
  it('offers a quick way back to the game and a way to disconnect', () => {
    const session = {
      resume: vi.fn(() => Promise.resolve(true)),
      leave: vi.fn(() => Promise.resolve()),
    };
    TestBed.configureTestingModule({
      imports: [WorldSessionDockComponent],
      providers: [{ provide: WorldSessionStore, useValue: session }],
    });
    const fixture = TestBed.createComponent(WorldSessionDockComponent);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll(
      'button',
    ) as NodeListOf<HTMLButtonElement>;

    expect(fixture.nativeElement.textContent).toContain('conectado em segundo plano');
    buttons[0]?.click();
    buttons[1]?.click();
    expect(session.resume).toHaveBeenCalledTimes(1);
    expect(session.leave).toHaveBeenCalledTimes(1);
  });
});

import { type Route, type Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import type { UnderConstructionModuleId } from './features/under-construction/under-construction.data';

const loadUnderConstruction = () =>
  import('./features/under-construction/under-construction.component').then(
    (m) => m.UnderConstructionComponent,
  );

function accountModuleRoute(
  path: string,
  title: string,
  moduleId: UnderConstructionModuleId,
): Route {
  return {
    path,
    title,
    canActivate: [authGuard],
    data: { moduleId },
    loadComponent: loadUnderConstruction,
  };
}

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Covenant — Iniciar',
    loadComponent: () =>
      import('./features/title-screen/title-screen.component').then((m) => m.TitleScreenComponent),
  },
  {
    path: 'inicio',
    title: 'Início — Covenant',
    loadComponent: () =>
      import('./features/home-hub/home-hub.component').then((m) => m.HomeHubComponent),
  },
  {
    path: 'personagem',
    title: 'Personagem — Covenant',
    loadComponent: () =>
      import('./features/character-studio/character-studio-page.component').then(
        (m) => m.CharacterStudioPageComponent,
      ),
  },
  {
    path: 'devkit',
    title: 'Assistente Devkit IA — Covenant',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/devkit-agent/devkit-agent-page.component').then(
        (m) => m.DevkitAgentPageComponent,
      ),
  },
  {
    path: 'mundo/explorar',
    title: 'Explorar o Mundo Vivo — Covenant',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/world-sandbox/world-sandbox-page.component').then(
        (m) => m.WorldSandboxPageComponent,
      ),
  },
  accountModuleRoute('mundo', 'Mundo Vivo — Covenant', 'world'),
  accountModuleRoute('combate', 'Arena & Guildas — Covenant', 'combat'),
  {
    path: '**',
    redirectTo: '',
  },
];

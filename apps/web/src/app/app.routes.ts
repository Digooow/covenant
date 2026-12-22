import { type Route, type Routes } from '@angular/router';
import { adminGuard, bookModeratorGuard, devkitGuard } from './core/guards/admin.guard';
import { authGuard } from './core/guards/auth.guard';
import { WORLD_GAME_ROUTE } from './core/stores/world-session.store';
import type { UnderConstructionModuleId } from './features/under-construction/under-construction.data';

const loadUnderConstruction = () =>
  import('./features/under-construction/under-construction.component').then(
    (m) => m.UnderConstructionComponent,
  );

const loadBookEditor = () =>
  import('./features/books/book-editor-page.component').then((m) => m.BookEditorPageComponent);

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
    canActivate: [authGuard, devkitGuard],
    loadComponent: () =>
      import('./features/devkit-agent/devkit-agent-page.component').then(
        (m) => m.DevkitAgentPageComponent,
      ),
  },
  {
    path: 'biblioteca',
    canActivate: [authGuard],
    children: [
      {
        path: '',
        title: 'Biblioteca — Covenant',
        loadComponent: () =>
          import('./features/books/books-library-page.component').then(
            (m) => m.BooksLibraryPageComponent,
          ),
      },
      {
        path: 'escrever',
        title: 'Escrever livro — Covenant',
        loadComponent: loadBookEditor,
      },
      {
        path: 'moderacao',
        title: 'Moderação de livros — Covenant',
        canActivate: [bookModeratorGuard],
        loadComponent: () =>
          import('./features/books/books-moderation-page.component').then(
            (m) => m.BooksModerationPageComponent,
          ),
      },
      {
        path: ':bookId',
        title: 'Leitura — Covenant',
        loadComponent: () =>
          import('./features/books/book-reader-page.component').then(
            (m) => m.BookReaderPageComponent,
          ),
      },
      {
        path: ':bookId/editar',
        title: 'Editar livro — Covenant',
        loadComponent: loadBookEditor,
      },
    ],
  },
  {
    path: WORLD_GAME_ROUTE.PATH,
    title: 'Explorar o Mundo Vivo — Covenant',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/world-sandbox/world-sandbox-page.component').then(
        (m) => m.WorldSandboxPageComponent,
      ),
  },
  {
    path: 'admin',
    title: 'Ops Console Admin — Covenant',
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import('./features/admin-console/admin-console-page.component').then(
        (m) => m.AdminConsolePageComponent,
      ),
  },
  {
    path: 'combate/arena',
    title: 'Arena da Cidadela — Covenant',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/combat-arena/combat-arena-page.component').then(
        (m) => m.CombatArenaPageComponent,
      ),
  },
  accountModuleRoute('mundo', 'Mundo Vivo — Covenant', 'world'),
  accountModuleRoute('combate', 'Arena & Guildas — Covenant', 'combat'),
  {
    path: '**',
    redirectTo: '',
  },
];

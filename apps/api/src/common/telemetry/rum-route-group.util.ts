/**
 * Rota mandada pelo navegador → grupo fixo para atributo de métrica. O valor
 * vem de um endpoint público e não autenticado: usado cru como `http.route`,
 * cada texto novo criava uma série nova (cardinalidade sem teto).
 */
const KNOWN_ROUTE_GROUPS = [
  '/inicio',
  '/personagem',
  '/devkit',
  '/biblioteca',
  '/mundo',
  '/admin',
  '/combate',
] as const;

export const ROOT_ROUTE_GROUP = '/';
export const UNKNOWN_ROUTE_GROUP = 'other';

export function toRumRouteGroup(route: string): string {
  const path = route.split(/[?#]/, 1)[0] ?? '';
  if (path === ROOT_ROUTE_GROUP || path === '') return ROOT_ROUTE_GROUP;
  const firstSegment = `/${path.split('/').find((segment) => segment.length > 0) ?? ''}`;
  return (
    KNOWN_ROUTE_GROUPS.find((group) => group === firstSegment) ??
    UNKNOWN_ROUTE_GROUP
  );
}

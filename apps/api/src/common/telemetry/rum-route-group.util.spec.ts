import {
  ROOT_ROUTE_GROUP,
  UNKNOWN_ROUTE_GROUP,
  toRumRouteGroup,
} from './rum-route-group.util';

describe('toRumRouteGroup', () => {
  it('reduz rotas conhecidas ao primeiro segmento', () => {
    expect(toRumRouteGroup('/mundo/explorar')).toBe('/mundo');
    expect(toRumRouteGroup('/biblioteca/123/editar?aba=2')).toBe('/biblioteca');
    expect(toRumRouteGroup('/inicio#topo')).toBe('/inicio');
  });

  it('trata a raiz como grupo próprio', () => {
    expect(toRumRouteGroup('/')).toBe(ROOT_ROUTE_GROUP);
    expect(toRumRouteGroup('/?utm=x')).toBe(ROOT_ROUTE_GROUP);
  });

  it('agrupa qualquer outro texto em um único valor', () => {
    expect(toRumRouteGroup('/qualquer-coisa-aleatoria-123')).toBe(
      UNKNOWN_ROUTE_GROUP,
    );
    expect(toRumRouteGroup('/x'.repeat(50))).toBe(UNKNOWN_ROUTE_GROUP);
  });
});

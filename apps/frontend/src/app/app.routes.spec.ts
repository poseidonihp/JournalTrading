import { reflectComponentType } from '@angular/core';
import type { Route } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from './app.routes';

/**
 * Aplana el árbol de rutas para incluir las hijas del shell.
 * @param routeList rutas de un nivel del árbol.
 * @returns {Route[]}
 */
function flattenRoutes(routeList: Route[]): Route[] {
  return routeList.flatMap(route => [route, ...flattenRoutes(route.children ?? [])]);
}

const lazyRoutes = flattenRoutes(routes)
  .filter(route => route.loadComponent !== undefined)
  .map(route => ({ path: route.path || '(raíz)', route }));

describe('app.routes', () => {
  it('declara rutas lazy', () => {
    expect(lazyRoutes.length).toBeGreaterThan(0);
  });

  it.each(lazyRoutes)('la ruta $path carga un componente standalone', async ({ route }) => {
    const loaded = await route.loadComponent?.();
    const component = typeof loaded === 'function' ? loaded : null;

    expect(component).not.toBeNull();
    expect(component && reflectComponentType(component)?.isStandalone).toBe(true);
  });
});

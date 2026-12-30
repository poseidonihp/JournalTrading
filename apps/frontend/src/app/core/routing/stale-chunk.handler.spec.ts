import { DOCUMENT, Injector, runInInjectionContext } from '@angular/core';
import { NavigationError } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationService } from '../notifications/notification.service';
import { handleStaleChunk } from './stale-chunk.handler';

const navigationId = 1;
const targetUrl = '/capital';

const assign = vi.fn();
const notifyError = vi.fn();
const injector = Injector.create({
  providers: [
    { provide: DOCUMENT, useValue: { location: { assign } } },
    { provide: NotificationService, useValue: { error: notifyError } },
  ],
});

/**
 * Ejecuta el manejador como lo hace el router.
 * @param message - Mensaje del error de navegación
 * @returns {void}
 */
function failNavigation(message: string): void {
  const navigation = new NavigationError(navigationId, targetUrl, new TypeError(message));
  runInInjectionContext(injector, () => handleStaleChunk(navigation));
}

describe('handleStaleChunk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it.each([
    'Failed to fetch dynamically imported module: http://localhost:4200/chunk-A.js',
    'error loading dynamically imported module: http://localhost:4200/chunk-A.js',
    'Importing a module script failed.',
  ])('recarga en la página pedida: %s', message => {
    failNavigation(message);

    expect(assign).toHaveBeenCalledExactlyOnceWith(targetUrl);
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('si vuelve a fallar enseguida avisa en vez de recargar en bucle', () => {
    failNavigation('Importing a module script failed.');
    failNavigation('Importing a module script failed.');

    expect(assign).toHaveBeenCalledOnce();
    expect(notifyError).toHaveBeenCalledOnce();
  });

  it('ignora los errores que no son de módulos', () => {
    failNavigation('Cannot match any routes');

    expect(assign).not.toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
  });
});

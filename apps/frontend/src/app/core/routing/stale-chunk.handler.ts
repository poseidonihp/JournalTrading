import { DOCUMENT, inject } from '@angular/core';
import type { NavigationError } from '@angular/router';
import { NotificationService } from '../notifications/notification.service';

/** Mensajes de Chrome, Firefox y Safari cuando falta un módulo diferido. */
const missingChunkPattern = /dynamically imported module|importing a module script failed/i;
const lastReloadKey = 'journal:chunkReloadAt';
const reloadCooldownSeconds = 10;
const reloadCooldownMs = reloadCooldownSeconds * 1000;

/**
 * Recarga la app en la página pedida cuando su módulo ya no existe en el servidor.
 * Pasa en pestañas abiertas antes de recompilar o desplegar.
 * @param {NavigationError} navigation - Navegación fallida del router
 * @returns {void}
 */
export function handleStaleChunk(navigation: NavigationError): void {
  if (!missingChunkPattern.test(errorMessage(navigation.error))) {
    return;
  }
  const notifications = inject(NotificationService);
  const page = inject(DOCUMENT).location;
  if (!claimReload()) {
    notifications.error('No se pudo cargar la página. Recarga la app con F5.');
    return;
  }
  page.assign(navigation.url);
}

/**
 * Texto de un error de tipo desconocido.
 * @param {unknown} error - Error de la navegación
 * @returns {string}
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reserva una recarga; false si acaba de haber otra, para no entrar en bucle.
 * @returns {boolean}
 */
function claimReload(): boolean {
  try {
    const now = Date.now();
    if (now - Number(sessionStorage.getItem(lastReloadKey)) < reloadCooldownMs) {
      return false;
    }
    sessionStorage.setItem(lastReloadKey, String(now));
    return true;
  } catch {
    // Sin sessionStorage no hay forma de evitar el bucle: mejor avisar.
    return false;
  }
}

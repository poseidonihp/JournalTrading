import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { authRefreshInterceptor } from './core/http/auth-refresh.interceptor';
import { handleStaleChunk } from './core/routing/stale-chunk.handler';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withNavigationErrorHandler(handleStaleChunk)),
    provideHttpClient(withFetch(), withInterceptors([authRefreshInterceptor])),
  ],
};

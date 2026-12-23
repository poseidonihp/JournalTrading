import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { App } from './app';

describe('App', () => {
  it('se crea y monta el router-outlet y los hosts globales', async () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;

    expect(fixture.componentInstance).toBeInstanceOf(App);
    expect(host.querySelector('router-outlet')).not.toBeNull();
    expect(host.querySelector('app-notification-host')).not.toBeNull();
    expect(host.querySelector('app-confirm-host')).not.toBeNull();
  });
});

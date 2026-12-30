import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { CapitalYear } from '@journal/shared-types';
import { Subject, firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ApiClient } from '../../core/http/api.client';
import { ReportsStore } from './reports.store';

const closedYear = 2026;
const newYear = 2027;

/**
 * Capital sin movimiento de un año, con el saldo indicado.
 * @param year - Año del reporte
 * @param balance - Apertura, base y cierre
 * @returns {CapitalYear}
 */
function capitalOf(year: number, balance: string): CapitalYear {
  return {
    openingBalance: balance,
    deposits: '0.00',
    withdrawals: '0.00',
    base: balance,
    net: '0.00',
    closingBalance: balance,
    year,
  };
}

/**
 * Crea el store con un API falso.
 * @param get - Implementación de `ApiClient.get`
 * @returns {ReportsStore}
 */
function createStore(get: Mock): ReportsStore {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiClient, useValue: { get } },
      { provide: AccountsStore, useValue: { selectedId: signal('ALL') } },
    ],
  });
  return TestBed.inject(ReportsStore);
}

describe('ReportsStore — cambio de año', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('ignora la respuesta de un año que ya no es el elegido', async () => {
    const slow = new Subject<CapitalYear>();
    const latest = capitalOf(newYear, '6000.00');
    const get = vi.fn().mockReturnValueOnce(firstValueFrom(slow)).mockResolvedValueOnce(latest);
    const store = createStore(get);

    const firstLoad = store.loadCapitalYear(closedYear);
    await store.loadCapitalYear(newYear);
    slow.next(capitalOf(closedYear, '5000.00'));
    await firstLoad;

    expect(store.capitalYear()).toEqual(latest);
  });

  it('vacía el reporte si falla la carga del año nuevo', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(capitalOf(closedYear, '5000.00'))
      .mockRejectedValueOnce(new Error('sin conexión'));
    const store = createStore(get);

    await store.loadCapitalYear(closedYear);
    await store.loadCapitalYear(newYear);

    expect(store.capitalYear()).toBeNull();
    expect(store.error()).not.toBeNull();
  });
});

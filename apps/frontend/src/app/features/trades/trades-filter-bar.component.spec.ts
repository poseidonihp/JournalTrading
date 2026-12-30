import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ApiClient } from '../../core/http/api.client';
import { InstrumentsStore } from '../../core/instruments/instruments.store';
import { NotificationService } from '../../core/notifications/notification.service';
import { TradeTypesStore } from '../../core/trade-types/trade-types.store';
import { InsightsStore } from '../dashboard/insights.store';
import { TradesFilterBarComponent } from './trades-filter-bar.component';
import { TradesStore } from './trades.store';

const newYearDay = new Date('2027-01-05T15:00:00.000Z');
const newYearRange = { from: '2027-01-01T00:00:00.000Z', to: '2027-12-31T23:59:59.999Z' };
const yearSelector = '.month-picker-select.year';
const clearSelector = '.clear-btn';

type BarHarness = {
  fixture: ComponentFixture<TradesFilterBarComponent>;
  host: HTMLElement;
  store: TradesStore;
};

/**
 * Monta la barra con el store real y un API falso.
 * @returns {Promise<BarHarness>}
 */
async function mountBar(): Promise<BarHarness> {
  const page = { items: [], total: 0, page: 1, pageSize: 50 };
  TestBed.configureTestingModule({
    imports: [TradesFilterBarComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiClient, useValue: { get: vi.fn().mockResolvedValue(page) } },
      { provide: AccountsStore, useValue: { selectedId: signal('ALL') } },
      { provide: NotificationService, useValue: { error: vi.fn() } },
      { provide: InstrumentsStore, useValue: { list: signal([]) } },
      { provide: TradeTypesStore, useValue: { types: signal([]) } },
      {
        provide: InsightsStore,
        useValue: {
          availableMonths: signal(['2027-01', '2026-12', '2026-11']),
          loadAvailableMonths: vi.fn().mockResolvedValue(null),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(TradesFilterBarComponent);
  await fixture.whenStable();
  return { host: fixture.nativeElement, store: TestBed.inject(TradesStore), fixture };
}

/**
 * Elige un año en el selector y espera el re-render.
 * @param harness - Barra montada
 * @param value - Valor de la opción; vacío es «Cualquier fecha»
 * @returns {Promise<void>}
 */
async function pickYear({ fixture, host }: BarHarness, value: string): Promise<void> {
  const select = host.querySelector<HTMLSelectElement>(yearSelector);
  if (!select) {
    throw new Error('No se encontró el selector de año');
  }
  select.value = value;
  select.dispatchEvent(new Event('change'));
  await fixture.whenStable();
}

describe('TradesFilterBarComponent — año nuevo', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: newYearDay }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('abre en el año en curso, ofrece 2026 y 2027, y no muestra «Limpiar»', async () => {
    const { host, store } = await mountBar();
    const select = host.querySelector<HTMLSelectElement>(yearSelector);
    const years = Array.from(select?.options ?? []).map(option => option.value);

    expect(store.filters()).toMatchObject(newYearRange);
    expect(select?.value).toBe('2027');
    expect(years).toEqual(['', '2027', '2026']);
    expect(host.querySelector(clearSelector)).toBeNull();
  });

  it('«Cualquier fecha» quita el periodo y «Limpiar» vuelve al año en curso', async () => {
    const harness = await mountBar();

    await pickYear(harness, '');
    expect(harness.store.filters().from).toBeUndefined();

    harness.host.querySelector<HTMLButtonElement>(clearSelector)?.click();
    await harness.fixture.whenStable();
    expect(harness.store.filters()).toMatchObject(newYearRange);
  });
});

import { Dialog } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ConfirmService } from '../../core/confirm/confirm.service';
import { ApiClient } from '../../core/http/api.client';
import { InstrumentsStore } from '../../core/instruments/instruments.store';
import { NotificationService } from '../../core/notifications/notification.service';
import { TradeTypesStore } from '../../core/trade-types/trade-types.store';
import { InsightsStore } from '../dashboard/insights.store';
import { TradesPage } from './trades.page';
import { TradesStore } from './trades.store';

const newYearDay = new Date('2027-01-01T15:00:00.000Z');
const emptyPeriodSelector = '[data-test="div-emptyperiod-page"]';
const anyDateSelector = '[data-test="button-anydate-page"]';
const newTradeSelector = '[data-test="button-newtrade-page"]';

type PageHarness = {
  fixture: ComponentFixture<TradesPage>;
  host: HTMLElement;
  store: TradesStore;
  get: Mock;
  open: Mock;
};

/**
 * Monta la página con el store real y un API sin trades.
 * @returns {Promise<PageHarness>}
 */
async function mountPage(): Promise<PageHarness> {
  const summary = {
    trades: 0,
    winners: 0,
    losers: 0,
    breakEven: 0,
    netTotal: '0.00',
    winnersNet: '0.00',
    losersNet: '0.00',
    bestNet: '0.00',
    worstNet: '0.00',
    activeDays: 0,
    firstEnteredAt: null,
    lastEnteredAt: null,
    equityCurve: ['0.00'],
  };
  const page = { items: [], total: 0, page: 1, pageSize: 50 };
  const get = vi.fn((path: string) => Promise.resolve(path === 'trades/summary' ? summary : page));
  const open = vi.fn().mockReturnValue({ closed: { pipe: () => ({ subscribe: vi.fn() }) } });
  const load = vi.fn().mockResolvedValue(null);
  TestBed.configureTestingModule({
    imports: [TradesPage],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiClient, useValue: { get } },
      { provide: AccountsStore, useValue: { selectedId: signal('ALL'), load } },
      { provide: NotificationService, useValue: { error: vi.fn() } },
      { provide: InstrumentsStore, useValue: { list: signal([]), load } },
      { provide: TradeTypesStore, useValue: { types: signal([]) } },
      { provide: ConfirmService, useValue: { ask: vi.fn() } },
      { provide: Dialog, useValue: { open } },
      {
        provide: InsightsStore,
        useValue: { availableMonths: signal(['2026-12']), loadAvailableMonths: load },
      },
    ],
  });
  const fixture = TestBed.createComponent(TradesPage);
  await fixture.whenStable();
  return { host: fixture.nativeElement, store: TestBed.inject(TradesStore), fixture, get, open };
}

describe('TradesPage — lista vacía', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: newYearDay }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('en un año nuevo nombra el periodo en vez de invitar al primer trade', async () => {
    const { host } = await mountPage();

    expect(host.querySelector(emptyPeriodSelector)?.textContent).toContain(
      'Sin resultados en 2027',
    );
    expect(host.textContent).not.toContain('Registrar el primer trade');
  });

  it('«Cualquier fecha» quita el periodo, recarga y conserva los demás filtros', async () => {
    const { fixture, host, store, get } = await mountPage();
    store.setFilter('direction', 'LONG');
    get.mockClear();

    host.querySelector<HTMLButtonElement>(anyDateSelector)?.click();
    await fixture.whenStable();

    const params = get.mock.calls.find(([path]) => path === 'trades')?.[1];
    expect(params).toMatchObject({ direction: 'LONG' });
    expect(params.from).toBeUndefined();
    expect(host.querySelector(emptyPeriodSelector)).toBeNull();
    expect(host.textContent).toContain('Registrar el primer trade');
  });

  it('nombra el mes elegido y deja registrar un trade', async () => {
    const { fixture, host, store, open } = await mountPage();
    store.setPeriod({ month: '2027-02' });
    await fixture.whenStable();

    expect(host.textContent).toContain('Sin resultados en febrero 2027');
    host.querySelector<HTMLButtonElement>(newTradeSelector)?.click();
    expect(open).toHaveBeenCalledOnce();
  });
});

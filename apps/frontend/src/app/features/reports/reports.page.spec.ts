import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { yearRange } from '../../shared/months';
import { InsightsStore } from '../dashboard/insights.store';
import { ReportsPage } from './reports.page';
import { ReportsStore } from './reports.store';

const closingYear = 2026;
const newYear = 2027;
const lastDays = new Date('2026-12-30T15:00:00.000Z');
const pickedMonth = 3;

/** Expone los miembros que usa la plantilla, que aquí se omite. */
type ReportsPageView = {
  availableYears(): number[];
  onYearChange(value: number): void;
  onDrawdownPeriodChange(selection: { year: number | null; month: number | null }): void;
};

type PageHarness = {
  fixture: ComponentFixture<ReportsPage>;
  page: ReportsPageView;
  loadDrawdown: Mock;
  loadCapitalYear: Mock;
};

/**
 * Monta la página sin plantilla, con stores falsos.
 * @returns {Promise<PageHarness>}
 */
async function mountPage(): Promise<PageHarness> {
  const load = vi.fn().mockResolvedValue(null);
  const loadDrawdown = vi.fn().mockResolvedValue(null);
  const loadCapitalYear = vi.fn().mockResolvedValue(null);
  TestBed.configureTestingModule({
    imports: [ReportsPage],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: ReportsStore,
        useValue: {
          loadYearly: load,
          loadTimePerf: load,
          loadYearKpis: load,
          loadCapitalYear,
          loadDrawdown,
        },
      },
      { provide: AccountsStore, useValue: { selectedId: signal('ALL'), load } },
      {
        provide: InsightsStore,
        useValue: { availableMonths: signal(['2026-12', '2026-11']), loadAvailableMonths: load },
      },
    ],
  }).overrideComponent(ReportsPage, { set: { template: '', imports: [] } });
  const fixture = TestBed.createComponent(ReportsPage);
  await fixture.whenStable();
  const page = fixture.componentInstance as unknown as ReportsPageView;
  return { fixture, page, loadDrawdown, loadCapitalYear };
}

describe('ReportsPage — año elegido', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: lastDays }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('en diciembre ofrece también el año siguiente', async () => {
    const { page } = await mountPage();

    expect(page.availableYears()).toEqual([newYear, closingYear]);
  });

  it('el drawdown abre en el año en curso, sigue al elegido y permite todo el histórico', async () => {
    const { fixture, page, loadDrawdown, loadCapitalYear } = await mountPage();
    expect(loadDrawdown).toHaveBeenLastCalledWith(yearRange(closingYear));

    page.onDrawdownPeriodChange({ year: closingYear, month: pickedMonth });
    page.onYearChange(newYear);
    await fixture.whenStable();
    expect(loadDrawdown).toHaveBeenLastCalledWith(yearRange(newYear));
    expect(loadCapitalYear).toHaveBeenLastCalledWith(newYear);

    page.onDrawdownPeriodChange({ year: null, month: null });
    await fixture.whenStable();
    expect(loadDrawdown).toHaveBeenLastCalledWith({});
  });
});

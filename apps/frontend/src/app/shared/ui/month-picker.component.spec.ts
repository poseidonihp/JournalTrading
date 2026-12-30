import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonthPickerComponent, type IMonthSelection } from './month-picker.component';

const closingYear = 2026;
const newYear = 2027;
const december = 12;
const lastDays = new Date('2026-12-30T15:00:00.000Z');
const midYear = new Date('2026-06-15T15:00:00.000Z');
const yearSelector = '.month-picker-select.year';

type PickerHarness = {
  fixture: ComponentFixture<MonthPickerComponent>;
  select: HTMLSelectElement;
  selections: IMonthSelection[];
};

/**
 * Monta el selector en diciembre de 2026, con datos hasta ese mes.
 * @param allowAllMonths - Si admite «todo el año»
 * @returns {Promise<PickerHarness>}
 */
async function mountPicker(allowAllMonths: boolean): Promise<PickerHarness> {
  TestBed.configureTestingModule({
    imports: [MonthPickerComponent],
    providers: [provideZonelessChangeDetection()],
  });
  const fixture = TestBed.createComponent(MonthPickerComponent);
  const selections: IMonthSelection[] = [];
  fixture.componentRef.setInput('year', closingYear);
  fixture.componentRef.setInput('month', december);
  fixture.componentRef.setInput('availableMonths', ['2026-12', '2026-11']);
  fixture.componentRef.setInput('allowAllMonths', allowAllMonths);
  fixture.componentInstance.selectionChange.subscribe(selection => selections.push(selection));
  await fixture.whenStable();
  const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
    yearSelector,
  );
  if (!select) {
    throw new Error('No se encontró el selector de año');
  }
  return { fixture, select, selections };
}

/**
 * Años ofrecidos, en orden.
 * @param select - Selector de año
 * @returns {number[]}
 */
function offeredYears(select: HTMLSelectElement): number[] {
  return Array.from(select.options).map(option => Number(option.value));
}

describe('MonthPickerComponent — año siguiente', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: lastDays }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('en diciembre ofrece el año siguiente aunque no tenga datos', async () => {
    const { select } = await mountPicker(true);

    expect(offeredYears(select)).toEqual([newYear, closingYear]);
  });

  it('a mitad de año no ofrece el siguiente', async () => {
    vi.setSystemTime(midYear);
    const { select } = await mountPicker(true);

    expect(offeredYears(select)).toEqual([closingYear]);
  });

  it.each([
    { allowAllMonths: true, month: null, caseName: 'completo si admite todo el año' },
    { allowAllMonths: false, month: 1, caseName: 'en enero si hay que elegir mes' },
  ])('elegir el año siguiente lo abre $caseName', async ({ allowAllMonths, month }) => {
    const { select, selections } = await mountPicker(allowAllMonths);

    select.value = String(newYear);
    select.dispatchEvent(new Event('change'));

    expect(selections).toEqual([{ year: newYear, month }]);
  });
});

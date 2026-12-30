import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { CapitalMovement, CapitalYear } from '@journal/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ConfirmService } from '../../core/confirm/confirm.service';
import { ApiClient } from '../../core/http/api.client';
import { NotificationService } from '../../core/notifications/notification.service';
import { CapitalMovementsDialogComponent } from './capital-movements-dialog.component';

const year = 2027;
const newYearDay = new Date('2027-01-05T15:00:00.000Z');
const lastDays = new Date('2026-12-30T15:00:00.000Z');
const targetSelector = '[data-test="input-openingtarget-modal"]';
const prepareSelector = '[data-test="button-prepareopening-modal"]';
const amountSelector = '[data-test="input-movementamount-modal"]';
const dateSelector = '[data-test="input-movementdate-modal"]';
const typeSelector = '[data-test="select-movementtype-modal"]';
const registerSelector = 'journal-submit-button button';
const scheduledSelector = '[data-test="label-scheduled-modal"]';

const account = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Cuenta demo',
  contributedCapital: '5000.00',
  currentBalance: '4321.55',
};

const capitalYear: CapitalYear = {
  openingBalance: '4321.55',
  deposits: '0.00',
  withdrawals: '0.00',
  base: '4321.55',
  net: '0.00',
  closingBalance: '4321.55',
  year,
};

/** Aportes de hoy y del próximo 1 de enero, vistos desde el 30 de diciembre. */
const movements: CapitalMovement[] = ['2026-12-30', `${year}-01-01`].map(day => ({
  id: day,
  accountId: account.id,
  type: 'DEPOSIT',
  amount: '500.00',
  occurredAt: `${day}T00:00:00.000Z`,
  note: null,
  createdAt: lastDays.toISOString(),
}));

type DialogHarness = {
  fixture: ComponentFixture<CapitalMovementsDialogComponent>;
  host: HTMLElement;
  post: Mock;
  info: Mock;
};

/**
 * Monta el diálogo, escribe el capital de arranque y prepara el ajuste.
 * @param target - Capital con el que se quiere arrancar
 * @param history - Movimientos que devuelve el API
 * @returns {Promise<DialogHarness>}
 */
async function prepare(target: string, history: CapitalMovement[] = []): Promise<DialogHarness> {
  const post = vi.fn().mockResolvedValue(null);
  const info = vi.fn();
  const get = vi.fn((path: string) =>
    Promise.resolve(path === 'insights/capital-year' ? capitalYear : history),
  );
  TestBed.configureTestingModule({
    imports: [CapitalMovementsDialogComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: DIALOG_DATA, useValue: account },
      { provide: DialogRef, useValue: { close: vi.fn() } },
      { provide: ApiClient, useValue: { get, post } },
      {
        provide: AccountsStore,
        useValue: { accounts: signal([account]), load: vi.fn().mockResolvedValue(null) },
      },
      { provide: ConfirmService, useValue: { ask: vi.fn() } },
      { provide: NotificationService, useValue: { success: vi.fn(), info } },
    ],
  });
  const fixture = TestBed.createComponent(CapitalMovementsDialogComponent);
  await fixture.whenStable();
  const host: HTMLElement = fixture.nativeElement;
  const input = requireControl(host, targetSelector);
  input.value = target;
  input.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  host.querySelector<HTMLButtonElement>(prepareSelector)?.click();
  await fixture.whenStable();
  return { fixture, host, post, info };
}

/**
 * Busca un control obligatorio y falla el test si no existe.
 * @param host - Elemento raíz del diálogo
 * @param selector - Selector CSS del control
 * @returns {HTMLInputElement}
 */
function requireControl(host: HTMLElement, selector: string): HTMLInputElement {
  const control = host.querySelector<HTMLInputElement>(selector);
  if (!control) {
    throw new Error(`No se encontró ${selector}`);
  }
  return control;
}

/**
 * Escribe un valor en un control del borrador y espera el re-render.
 * @param harness - Diálogo montado
 * @param selector - Selector CSS del control
 * @param value - Valor nuevo
 * @returns {Promise<void>}
 */
async function fill(
  { fixture, host }: DialogHarness,
  selector: string,
  value: string,
): Promise<void> {
  const input = requireControl(host, selector);
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await fixture.whenStable();
}

/**
 * Registra el borrador y espera a que termine la petición.
 * @param harness - Diálogo montado
 * @returns {Promise<void>}
 */
async function register({ fixture, host }: DialogHarness): Promise<void> {
  host.querySelector<HTMLButtonElement>(registerSelector)?.click();
  await fixture.whenStable();
}

/**
 * Texto de la opción elegida en el tipo de movimiento.
 * @param host - Elemento raíz del diálogo
 * @returns {string}
 */
function selectedType(host: HTMLElement): string {
  const select = host.querySelector<HTMLSelectElement>(typeSelector);
  return select?.selectedOptions[0]?.textContent?.trim() ?? '';
}

describe('CapitalMovementsDialogComponent — arrancar el año', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: newYearDay }));
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('en diciembre prepara ya el año siguiente, sin tocar el que termina', async () => {
    vi.setSystemTime(lastDays);
    const { host } = await prepare('6000');

    expect(host.textContent).toContain(`Arrancar ${year} con capital nuevo`);
    expect(requireControl(host, dateSelector).value).toBe(`${year}-01-01`);
  });

  it('un capital mayor prepara un aporte por la diferencia el 1 de enero', async () => {
    const { host, post } = await prepare('6000');

    expect(selectedType(host)).toBe('Aporte');
    expect(requireControl(host, amountSelector).value).toBe('1678.45');
    expect(requireControl(host, dateSelector).value).toBe(`${year}-01-01`);
    expect(post).not.toHaveBeenCalled();
  });

  it('un capital menor prepara un retiro', async () => {
    const { host } = await prepare('4000');

    expect(selectedType(host)).toBe('Retiro');
    expect(requireControl(host, amountSelector).value).toBe('321.55');
  });

  it('si el capital ya coincide avisa y no prepara nada', async () => {
    const { host, info } = await prepare(capitalYear.base);

    expect(info).toHaveBeenCalledOnce();
    expect(requireControl(host, amountSelector).value).toBe('');
  });

  it('tras registrar el ajuste el siguiente movimiento vuelve a ser un aporte de hoy', async () => {
    vi.setSystemTime(lastDays);
    const harness = await prepare('4000');

    await register(harness);

    expect(harness.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ type: 'WITHDRAWAL', occurredAt: `${year}-01-01T00:00:00.000Z` }),
    );
    expect(requireControl(harness.host, dateSelector).value).toBe('2026-12-30');
    expect(selectedType(harness.host)).toBe('Aporte');
    expect(requireControl(harness.host, amountSelector).value).toBe('');
  });

  it('si el registro falla conserva el ajuste preparado para reintentar', async () => {
    const harness = await prepare('6000');
    harness.post.mockRejectedValueOnce(new Error('sin conexión'));

    await register(harness);

    expect(requireControl(harness.host, amountSelector).value).toBe('1678.45');
    expect(requireControl(harness.host, dateSelector).value).toBe(`${year}-01-01`);
  });

  it('conserva la fecha que eligió el usuario al registrar varios movimientos', async () => {
    const harness = await prepare('6000');
    await register(harness);

    await fill(harness, dateSelector, '2026-11-15');
    await fill(harness, amountSelector, '300');
    await register(harness);

    expect(requireControl(harness.host, dateSelector).value).toBe('2026-11-15');
  });

  it('marca como programado solo el movimiento que aún no llega', async () => {
    vi.setSystemTime(lastDays);
    const { host } = await prepare('6000', movements);

    const scheduled = host.querySelectorAll(scheduledSelector);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.closest('tr')?.textContent).toContain('01/01/2027');
  });

  it('un monto inválido deja el botón deshabilitado', async () => {
    const { host } = await prepare('6.000,50');

    expect(host.querySelector<HTMLButtonElement>(prepareSelector)?.disabled).toBe(true);
  });
});

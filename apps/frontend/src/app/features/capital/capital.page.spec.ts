import { Dialog } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Account } from '@journal/shared-types';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ConfirmService } from '../../core/confirm/confirm.service';
import { CapitalPage } from './capital.page';

const firstChargedAt = '2026-01-01T00:00:00.000Z';
const feeAmountSelector = '[data-test="input-feeamount-editor"]';
const feeStartSelector = '[data-test="select-feestart-editor"]';
const initialBalanceSelector = '[data-test="input-initialbalance-editor"]';
const editSelector = '[data-test="action-edit-page"]';
const saveSelector = '[data-test="button-save-editor"]';

const account: Account = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Cuenta demo',
  broker: null,
  currency: 'USD',
  initialBalance: '5000',
  initialBalanceAt: null,
  depositsTotal: '0.00',
  withdrawalsTotal: '0.00',
  contributedCapital: '5000.00',
  currentBalance: '4800.00',
  isActive: true,
  dataFeeEnabled: true,
  dataFeeAmount: '16',
  dataFeeFrequency: 'MONTHLY',
  dataFeeNextChargeAt: '2027-01-01T00:00:00.000Z',
  dataFeeLastChargedAt: '2026-12-01T00:00:00.000Z',
  dataFeeFirstChargedAt: firstChargedAt,
  dataFeeAmountSince: firstChargedAt,
};

type PageHarness = {
  fixture: ComponentFixture<CapitalPage>;
  host: HTMLElement;
  update: Mock;
  ask: Mock;
};

/**
 * Monta la página con una cuenta y abre su edición.
 * @param confirmed - Respuesta del diálogo de confirmación
 * @returns {Promise<PageHarness>}
 */
async function mountEditing(confirmed: boolean): Promise<PageHarness> {
  const update = vi.fn().mockResolvedValue(account);
  const ask = vi.fn().mockResolvedValue(confirmed);
  TestBed.configureTestingModule({
    imports: [CapitalPage],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: AccountsStore,
        useValue: {
          accounts: signal([account]),
          loading: signal(false),
          load: vi.fn().mockResolvedValue(null),
          update,
        },
      },
      { provide: ConfirmService, useValue: { ask } },
      { provide: Dialog, useValue: { open: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(CapitalPage);
  await fixture.whenStable();
  const harness: PageHarness = { host: fixture.nativeElement, fixture, update, ask };
  await click(harness, editSelector);
  return harness;
}

/**
 * Hace clic en un elemento obligatorio y espera el re-render.
 * @param harness - Página montada
 * @param selector - Selector CSS del botón
 * @returns {Promise<void>}
 */
async function click({ fixture, host }: PageHarness, selector: string): Promise<void> {
  host.querySelector<HTMLButtonElement>(selector)?.click();
  await fixture.whenStable();
}

/**
 * Escribe en un input o select y espera el re-render.
 * @param harness - Página montada
 * @param selector - Selector CSS del control
 * @param value - Valor nuevo
 * @returns {Promise<void>}
 */
async function setValue(
  { fixture, host }: PageHarness,
  selector: string,
  value: string,
): Promise<void> {
  const control = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
  if (!control) {
    throw new Error(`No se encontró ${selector}`);
  }
  control.value = value;
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
  await fixture.whenStable();
}

describe('CapitalPage — edición de una cuenta con historial', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('subir el fee no reescribe los cargos emitidos si no se elige periodo', async () => {
    const harness = await mountEditing(true);

    await setValue(harness, feeAmountSelector, '20');
    await click(harness, saveSelector);

    const [, dto] = harness.update.mock.calls[0] ?? [];
    expect(dto.dataFeeAmount).toBe('20');
    expect(dto.dataFeeNextChargeAt).toBeUndefined();
  });

  it('respeta el periodo elegido a mano al subir el fee', async () => {
    const harness = await mountEditing(true);
    await setValue(harness, feeAmountSelector, '20');
    const select = harness.host.querySelector<HTMLSelectElement>(feeStartSelector);
    const latestPeriod = select?.options[1]?.value ?? '';

    await setValue(harness, feeStartSelector, latestPeriod);
    await click(harness, saveSelector);

    const [, dto] = harness.update.mock.calls[0] ?? [];
    expect(latestPeriod).not.toBe('');
    expect(dto.dataFeeNextChargeAt).toBe(latestPeriod);
  });

  it('cambiar el capital inicial pide confirmación y no guarda si se cancela', async () => {
    const harness = await mountEditing(false);

    await setValue(harness, initialBalanceSelector, '6000');
    await click(harness, saveSelector);

    expect(harness.ask).toHaveBeenCalledOnce();
    expect(harness.update).not.toHaveBeenCalled();
  });

  it('guardar sin tocar el capital inicial no pide confirmación', async () => {
    const harness = await mountEditing(false);

    await click(harness, saveSelector);

    expect(harness.ask).not.toHaveBeenCalled();
    expect(harness.update).toHaveBeenCalledOnce();
  });
});

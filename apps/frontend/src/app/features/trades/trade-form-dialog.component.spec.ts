import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Instrument, Trade, TradeType } from '@journal/shared-types';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { InstrumentsStore } from '../../core/instruments/instruments.store';
import { TradeTypesStore } from '../../core/trade-types/trade-types.store';
import { TradeFormDialogComponent, type TradeFormDialogData } from './trade-form-dialog.component';
import { TradesStore } from './trades.store';

const accountId = '11111111-1111-4111-8111-111111111111';
const instrumentId = '22222222-2222-4222-8222-222222222222';
const tradeTypeId = '33333333-3333-4333-8333-333333333333';
const tradeId = '44444444-4444-4444-8444-444444444444';
const storedEntryPrice = '29100';

const priceCheckboxSelector = '[data-test="checkbox-pricedata-modal"]';
const entryPriceSelector = '[data-test="input-entryprice-modal"]';
const priceInputSelectors = [
  'entryprice',
  'exitprice',
  'plannedstop',
  'plannedtarget',
  'mae',
  'mfe',
]
  .map(name => `[data-test="input-${name}-modal"]`)
  .join(', ');

const instrument: Instrument = {
  id: instrumentId,
  symbol: 'MNQ',
  name: 'Micro Nasdaq',
  category: 'FUTURE',
  pointValue: '2',
  defaultCommissionPerContract: '0.62',
  tickSize: '0.25',
  currency: 'USD',
};

const tradeType: TradeType = {
  id: tradeTypeId,
  name: 'Continuación',
  color: '#f59e0b',
  code: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const tradeWithoutPrices: Trade = {
  id: tradeId,
  instrumentSymbol: 'MNQ',
  enteredAt: '2026-08-20T09:13:00.000Z',
  exitedAt: '2026-08-20T09:16:00.000Z',
  durationSeconds: 180,
  contracts: 1,
  direction: 'LONG',
  tradeTypeName: 'Continuación',
  tradeTypeColor: '#f59e0b',
  entryReason: null,
  exitReason: 'TARGET',
  emotion: 'CONFIDENT',
  pointsTotal: '10',
  entryPrice: null,
  exitPrice: null,
  plannedStop: null,
  plannedTarget: null,
  mae: null,
  mfe: null,
  pointValueSnapshot: '2',
  gross: '20.00',
  commission: '0.62',
  net: '19.38',
  notes: null,
  source: 'MANUAL',
  createdAt: '2026-08-20T09:20:00.000Z',
  updatedAt: '2026-08-20T09:20:00.000Z',
  media: [],
  accountId,
  instrumentId,
  tradeTypeId,
};

const tradeWithPrices: Trade = { ...tradeWithoutPrices, entryPrice: storedEntryPrice, mae: '5' };

const clearedPriceFields = {
  entryPrice: null,
  exitPrice: null,
  plannedStop: null,
  plannedTarget: null,
  mae: null,
  mfe: null,
};

const contractsSelector = '[formcontrolname="contracts"]';
const netOverrideSelector = '[aria-label="Neto manual (USD)"]';
const commissionSelector = '[formcontrolname="commission"]';
const pricedContracts = 2;
const oldRate = 0.5;
const storedCommission = oldRate * pricedContracts;
const updatedContracts = 3;

/** Trade guardado con otra tarifa y otro valor por punto que los del catálogo actual. */
const tradeWithOldRates: Trade = {
  ...tradeWithoutPrices,
  contracts: pricedContracts,
  pointValueSnapshot: '1',
  gross: '20.00',
  commission: storedCommission.toFixed(2),
  net: '19.00',
};

/** Neto guardado cuando la comisión de 0.625 se redondeó después de restarla. */
const tradeWithRoundedNet: Trade = {
  ...tradeWithoutPrices,
  gross: '20.00',
  commission: '0.63',
  net: '19.38',
};

type DialogHarness = {
  fixture: ComponentFixture<TradeFormDialogComponent>;
  host: HTMLElement;
  trades: { create: Mock; update: Mock };
};

/**
 * Monta el diálogo con stores falsos; sin `trade` abre en modo "nuevo".
 * @param trade - Trade a editar, o null para crear uno nuevo
 * @returns {Promise<DialogHarness>}
 */
async function mountDialog(trade: Trade | null): Promise<DialogHarness> {
  const data: TradeFormDialogData = trade ? { trade } : {};
  const trades = {
    create: vi.fn().mockResolvedValue(tradeWithoutPrices),
    update: vi.fn().mockResolvedValue(tradeWithoutPrices),
    uploadMedia: vi.fn().mockResolvedValue([]),
    deleteMedia: vi.fn().mockResolvedValue(null),
  };
  const account = { id: accountId, name: 'Cuenta demo', isActive: true };
  TestBed.configureTestingModule({
    imports: [TradeFormDialogComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: DIALOG_DATA, useValue: data },
      { provide: DialogRef, useValue: { close: vi.fn() } },
      {
        provide: AccountsStore,
        useValue: {
          accounts: signal([account]),
          activeAccounts: signal([account]),
          selectedId: signal(accountId),
        },
      },
      {
        provide: InstrumentsStore,
        useValue: { list: signal([instrument]), load: vi.fn().mockResolvedValue(null) },
      },
      {
        provide: TradeTypesStore,
        useValue: { types: signal([tradeType]), load: vi.fn().mockResolvedValue(null) },
      },
      { provide: TradesStore, useValue: trades },
    ],
  });
  const fixture = TestBed.createComponent(TradeFormDialogComponent);
  await fixture.whenStable();
  return { host: fixture.nativeElement, fixture, trades };
}

/**
 * Busca un elemento obligatorio del diálogo y falla el test si no existe.
 * @param host - Elemento raíz del componente montado
 * @param selector - Selector CSS del elemento
 * @returns {HTMLInputElement}
 */
function requireInput(host: HTMLElement, selector: string): HTMLInputElement {
  const input = host.querySelector<HTMLInputElement>(selector);
  if (!input) {
    throw new Error(`No se encontró ${selector}`);
  }
  return input;
}

/**
 * Hace clic en el check de precios y espera el re-render.
 * @param harness - Diálogo montado
 * @returns {Promise<void>}
 */
async function togglePriceCheckbox({ fixture, host }: DialogHarness): Promise<void> {
  requireInput(host, priceCheckboxSelector).click();
  await fixture.whenStable();
}

describe('TradeFormDialogComponent — check de precios y excursión', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('un trade nuevo oculta los seis campos hasta marcar el check', async () => {
    const harness = await mountDialog(null);

    expect(requireInput(harness.host, priceCheckboxSelector).checked).toBe(false);
    expect(harness.host.querySelectorAll(priceInputSelectors)).toHaveLength(0);

    await togglePriceCheckbox(harness);

    expect(harness.host.querySelectorAll(priceInputSelectors)).toHaveLength(6);
  });

  it('editar un trade con precios arranca con el check marcado y los valores visibles', async () => {
    const { host } = await mountDialog(tradeWithPrices);

    expect(requireInput(host, priceCheckboxSelector).checked).toBe(true);
    expect(host.querySelectorAll(priceInputSelectors)).toHaveLength(6);
    expect(requireInput(host, entryPriceSelector).value).toBe(storedEntryPrice);
  });

  it('editar un trade sin precios arranca con el check desmarcado', async () => {
    const { host } = await mountDialog(tradeWithoutPrices);

    expect(requireInput(host, priceCheckboxSelector).checked).toBe(false);
    expect(host.querySelectorAll(priceInputSelectors)).toHaveLength(0);
  });

  it('desmarcar y volver a marcar conserva los valores en el formulario', async () => {
    const harness = await mountDialog(tradeWithPrices);

    await togglePriceCheckbox(harness);
    await togglePriceCheckbox(harness);

    expect(requireInput(harness.host, entryPriceSelector).value).toBe(storedEntryPrice);
  });

  it('guardar con el check desmarcado envía los seis campos en null', async () => {
    const harness = await mountDialog(tradeWithPrices);

    await togglePriceCheckbox(harness);
    await harness.fixture.componentInstance.submit();

    expect(harness.trades.update).toHaveBeenCalledWith(
      tradeId,
      expect.objectContaining(clearedPriceFields),
    );
  });

  it('guardar con el check marcado envía el precio como decimal en string', async () => {
    const harness = await mountDialog(null);

    await togglePriceCheckbox(harness);
    const entryInput = requireInput(harness.host, entryPriceSelector);
    entryInput.value = '21000.5';
    entryInput.dispatchEvent(new Event('input'));
    await harness.fixture.componentInstance.submit();

    expect(harness.trades.create).toHaveBeenCalledWith(
      expect.objectContaining({ entryPrice: '21000.5', exitPrice: null, mae: null }),
    );
  });
});

describe('TradeFormDialogComponent — importes de un trade existente', () => {
  afterEach(() => TestBed.resetTestingModule());

  /**
   * Escribe en un input del diálogo y espera el re-render.
   * @param harness - Diálogo montado
   * @param selector - Selector CSS del input
   * @param value - Texto a escribir
   * @returns {Promise<void>}
   */
  async function typeInto(
    { fixture, host }: DialogHarness,
    selector: string,
    value: string,
  ): Promise<void> {
    const input = requireInput(host, selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('cambiar contratos usa la tarifa del trade, no la del catálogo', async () => {
    const harness = await mountDialog(tradeWithOldRates);

    await typeInto(harness, contractsSelector, String(updatedContracts));

    expect(Number(requireInput(harness.host, commissionSelector).value)).toBe(
      oldRate * updatedContracts,
    );
  });

  it('la vista previa muestra el bruto guardado aunque cambie el catálogo', async () => {
    const { host } = await mountDialog(tradeWithOldRates);

    expect(host.querySelector('.stats')?.textContent).toContain('20.00');
  });

  it('un trade nuevo usa la tarifa vigente del instrumento', async () => {
    const harness = await mountDialog(null);

    await typeInto(harness, contractsSelector, String(updatedContracts));

    expect(Number(requireInput(harness.host, commissionSelector).value)).toBeCloseTo(
      Number(instrument.defaultCommissionPerContract) * updatedContracts,
    );
  });

  it('un neto manual sobrevive a abrir y guardar', async () => {
    const harness = await mountDialog({ ...tradeWithOldRates, net: '15.00' });

    await harness.fixture.componentInstance.submit();

    expect(harness.trades.update).toHaveBeenCalledWith(
      tradeId,
      expect.objectContaining({ netOverride: '15' }),
    );
  });

  it('un centavo de redondeo no se toma por un neto manual', async () => {
    const harness = await mountDialog(tradeWithRoundedNet);

    expect(harness.host.querySelector(netOverrideSelector)).toBeNull();
    expect(harness.host.querySelector('.stats')?.textContent).toContain('19.38');

    await typeInto(harness, contractsSelector, String(updatedContracts));
    expect(harness.host.querySelector('.stats')?.textContent).toContain('58.11');
    await harness.fixture.componentInstance.submit();

    expect(harness.trades.update).toHaveBeenCalledWith(
      tradeId,
      expect.objectContaining({ contracts: updatedContracts, netOverride: null }),
    );
  });

  it('dos centavos de diferencia sí son un neto manual', async () => {
    const { host } = await mountDialog({ ...tradeWithRoundedNet, net: '19.39' });

    expect(requireInput(host, netOverrideSelector).value).toBe('19.39');
  });

  it('la vista previa resta la comisión en centavos, como el backend', async () => {
    const harness = await mountDialog({ ...tradeWithoutPrices, commission: '0.50', net: '19.50' });

    await typeInto(harness, commissionSelector, '0.625');

    expect(harness.host.querySelector('.stats')?.textContent).toContain('19.37');
  });

  it('sin neto manual guarda sin override y con la comisión original', async () => {
    const harness = await mountDialog(tradeWithOldRates);

    await harness.fixture.componentInstance.submit();

    expect(harness.trades.update).toHaveBeenCalledWith(
      tradeId,
      expect.objectContaining({ commission: String(storedCommission), netOverride: null }),
    );
  });
});

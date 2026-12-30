import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { ConfirmService } from '../../core/confirm/confirm.service';
import { ApiClient } from '../../core/http/api.client';
import { NotificationService } from '../../core/notifications/notification.service';
import { InsightsStore } from '../dashboard/insights.store';
import { MentorPage } from './mentor.page';

const oldConsentKey = 'journal:mentorConsent';
const generateSelector = '.mentor-generate button';

/** Lo mínimo del digest para que la página habilite el botón de generar. */
const digest = {
  period: { label: 'Diciembre 2026' },
  accountLabel: 'Cuenta demo',
  mixedCurrencies: false,
  overall: { trades: 12, tradingDays: 4, avgTradesPerDay: 3, netAfterDataFees: '700.00' },
  evidence: { label: 'Oct–Dic 2026', trades: 40 },
  sourceMix: { manual: 40, imported: 0, importedPct: 0 },
  followUp: [],
  execution: null,
};

type PageHarness = {
  fixture: ComponentFixture<MentorPage>;
  ask: Mock;
  post: Mock;
};

/**
 * Monta la página sin los paneles hijos y con un API falso.
 * @param accepted - Respuesta del usuario al consentimiento
 * @returns {Promise<PageHarness>}
 */
async function mountPage(accepted: boolean): Promise<PageHarness> {
  const ask = vi.fn().mockResolvedValue(accepted);
  const post = vi.fn().mockResolvedValue({ status: 'OK', cached: false, advice: null, digest });
  const get = vi.fn((path: string) => {
    if (path === 'mentor/digest') {
      return Promise.resolve(digest);
    }
    return Promise.resolve(path === 'mentor/reports' ? [] : null);
  });
  TestBed.configureTestingModule({
    imports: [MentorPage],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiClient, useValue: { get, post } },
      { provide: ConfirmService, useValue: { ask } },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      {
        provide: AccountsStore,
        useValue: {
          accounts: signal([]),
          selectedId: signal('ALL'),
          load: vi.fn().mockResolvedValue(null),
        },
      },
      {
        provide: InsightsStore,
        useValue: {
          availableMonths: signal([]),
          loadAvailableMonths: vi.fn().mockResolvedValue(null),
        },
      },
    ],
  });
  // Los paneles tienen sus propios tests; aquí solo importa el consentimiento.
  const template = `<div class="mentor-generate">
    <button type="button" [disabled]="!canGenerate()" (click)="onGenerate()"></button>
  </div>`;
  TestBed.overrideComponent(MentorPage, { set: { imports: [], template } });
  const fixture = TestBed.createComponent(MentorPage);
  await fixture.whenStable();
  return { fixture, ask, post };
}

/**
 * Pulsa «Generar análisis» y espera a que termine.
 * @param harness - Página montada
 * @returns {Promise<void>}
 */
async function generate({ fixture }: PageHarness): Promise<void> {
  const host: HTMLElement = fixture.nativeElement;
  host.querySelector<HTMLButtonElement>(generateSelector)?.click();
  await fixture.whenStable();
}

describe('MentorPage — consentimiento', () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('vuelve a preguntar a quien aceptó antes, y avisa de los dos meses anteriores', async () => {
    localStorage.setItem(oldConsentKey, 'true');
    const harness = await mountPage(true);

    await generate(harness);

    expect(harness.ask).toHaveBeenCalledOnce();
    expect(harness.ask).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('dos meses anteriores') }),
    );
    expect(harness.post).toHaveBeenCalledOnce();
  });

  it('sin aceptar no envía nada', async () => {
    const harness = await mountPage(false);

    await generate(harness);

    expect(harness.post).not.toHaveBeenCalled();
  });

  it('tras aceptar no vuelve a preguntar', async () => {
    const harness = await mountPage(true);

    await generate(harness);
    await generate(harness);

    expect(harness.ask).toHaveBeenCalledOnce();
    expect(harness.post).toHaveBeenCalledTimes(2);
  });
});

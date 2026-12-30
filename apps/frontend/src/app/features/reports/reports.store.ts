import { Injectable, inject, signal, type WritableSignal } from '@angular/core';
import type {
  CapitalYear,
  DrawdownReport,
  KpiSummary,
  TimePerformanceReport,
  YearlyReport,
} from '@journal/shared-types';
import { ApiClient } from '../../core/http/api.client';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { yearRange } from '../../shared/months';

/** Rango de la consulta de drawdown: un mes, un año completo, o todo el histórico. */
export interface IDrawdownRange {
  month?: string;
  from?: string;
  to?: string;
}

@Injectable({ providedIn: 'root' })
export class ReportsStore {
  private readonly api = inject(ApiClient);
  private readonly accounts = inject(AccountsStore);

  private readonly _drawdown = signal<DrawdownReport | null>(null);
  private readonly _yearly = signal<YearlyReport | null>(null);
  private readonly _timePerf = signal<TimePerformanceReport | null>(null);
  private readonly _yearKpis = signal<KpiSummary | null>(null);
  private readonly _capitalYear = signal<CapitalYear | null>(null);
  private readonly _loading = signal<boolean>(false);
  private readonly _yearlyLoading = signal<boolean>(false);
  private readonly _timePerfLoading = signal<boolean>(false);
  private readonly _yearKpisLoading = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _latest = new Map<object, Promise<unknown>>();

  readonly drawdown = this._drawdown.asReadonly();
  readonly yearly = this._yearly.asReadonly();
  readonly timePerf = this._timePerf.asReadonly();
  readonly yearKpis = this._yearKpis.asReadonly();
  readonly capitalYear = this._capitalYear.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly yearlyLoading = this._yearlyLoading.asReadonly();
  readonly timePerfLoading = this._timePerfLoading.asReadonly();
  readonly yearKpisLoading = this._yearKpisLoading.asReadonly();
  readonly error = this._error.asReadonly();

  async loadDrawdown(range: IDrawdownRange = {}): Promise<void> {
    const accountId = this.activeAccountId();
    const request = this.api.get<DrawdownReport>('insights/drawdown', { accountId, ...range });
    await this._track(this._drawdown, request, this._loading);
  }

  async loadYearly(year: number): Promise<void> {
    const accountId = this.activeAccountId();
    const request = this.api.get<YearlyReport>('insights/yearly', { accountId, year });
    await this._track(this._yearly, request, this._yearlyLoading);
  }

  /** Mismos KPIs del dashboard pero con el rango completo del año seleccionado. */
  async loadYearKpis(year: number): Promise<void> {
    const accountId = this.activeAccountId();
    const request = this.api.get<KpiSummary>('insights/kpis', { accountId, ...yearRange(year) });
    await this._track(this._yearKpis, request, this._yearKpisLoading);
  }

  async loadTimePerf(year: number): Promise<void> {
    const accountId = this.activeAccountId();
    const request = this.api.get<TimePerformanceReport>('insights/time-performance', {
      accountId,
      year,
    });
    await this._track(this._timePerf, request, this._timePerfLoading);
  }

  /** Capital de apertura, aportes y cierre del año seleccionado. */
  async loadCapitalYear(year: number): Promise<void> {
    const accountId = this.activeAccountId();
    const request = this.api.get<CapitalYear>('insights/capital-year', { accountId, year });
    await this._track(this._capitalYear, request);
  }

  /**
   * Guarda la respuesta de un reporte, salvo que ya se haya pedido otra después.
   * Si falla lo vacía, para no dejar cifras de otro año en pantalla.
   * @private
   * @param {WritableSignal<T | null>} target - Señal del reporte
   * @param {Promise<T>} request - Petición en curso
   * @param {WritableSignal<boolean>} [loading] - Indicador de carga del reporte
   * @returns {Promise<void>}
   */
  private async _track<T>(
    target: WritableSignal<T | null>,
    request: Promise<T>,
    loading?: WritableSignal<boolean>,
  ): Promise<void> {
    this._latest.set(target, request);
    const isLatest = (): boolean => this._latest.get(target) === request;
    loading?.set(true);
    this._error.set(null);
    try {
      const report = await request;
      if (isLatest()) {
        target.set(report);
      }
    } catch (err) {
      if (isLatest()) {
        target.set(null);
        this._error.set(ApiClient.messageFromError(err));
      }
    } finally {
      if (isLatest()) {
        loading?.set(false);
      }
    }
  }

  private activeAccountId(): string | undefined {
    const id = this.accounts.selectedId();
    return id && id !== 'ALL' ? id : undefined;
  }
}

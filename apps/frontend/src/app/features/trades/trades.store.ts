import { Injectable, computed, inject, signal } from '@angular/core';
import {
  TradeSortEnum,
  type CreateTradeDto,
  type Trade,
  type TradeFilters,
  type TradeListResponse,
  type TradeListSummary,
  type TradeMedia,
  type TradeSort,
  type UpdateTradeDto,
} from '@journal/shared-types';
import { ApiClient } from '../../core/http/api.client';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { NotificationService } from '../../core/notifications/notification.service';
import { yearRange } from '../../shared/months';

export type ClientTradeFilters = Partial<
  Pick<
    TradeFilters,
    | 'instrumentId'
    | 'tradeTypeId'
    | 'emotion'
    | 'direction'
    | 'exitReason'
    | 'month'
    | 'from'
    | 'to'
  >
> & {
  page?: number;
  pageSize?: number;
};

/** Periodo del listado: un mes exacto, un año completo (`from`/`to`), o nada. */
export interface ITradePeriod {
  month?: string;
  from?: string;
  to?: string;
}

const DEFAULT_PAGE_SIZE = 50;
const zeroMoney = '0.00';

// Resumen que se muestra antes de la primera respuesta del backend.
const emptySummary: TradeListSummary = {
  trades: 0,
  winners: 0,
  losers: 0,
  breakEven: 0,
  netTotal: zeroMoney,
  winnersNet: zeroMoney,
  losersNet: zeroMoney,
  bestNet: zeroMoney,
  worstNet: zeroMoney,
  activeDays: 0,
  firstEnteredAt: null,
  lastEnteredAt: null,
  equityCurve: [zeroMoney],
};

/**
 * Periodo con el que abre el listado: el año en curso.
 * @returns {ITradePeriod}
 */
export function defaultTradePeriod(): ITradePeriod {
  return yearRange(new Date().getFullYear());
}

/**
 * Filtros de partida del listado, sin más criterio que el periodo.
 * @returns {ClientTradeFilters}
 */
function defaultFilters(): ClientTradeFilters {
  return { page: 1, pageSize: DEFAULT_PAGE_SIZE, ...defaultTradePeriod() };
}

export type { TradeSort };
export type TradeDensity = 'compact' | 'cozy' | 'roomy';
export const TRADE_SORTS: readonly TradeSort[] = TradeSortEnum.options;
export const TRADE_DENSITIES: readonly TradeDensity[] = ['compact', 'cozy', 'roomy'];

@Injectable({ providedIn: 'root' })
export class TradesStore {
  private readonly api = inject(ApiClient);
  private readonly accounts = inject(AccountsStore);
  private readonly notify = inject(NotificationService);

  private readonly _items = signal<Trade[]>([]);
  private readonly _total = signal<number>(0);
  private readonly _summary = signal<TradeListSummary>(emptySummary);
  private readonly _loading = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _filters = signal<ClientTradeFilters>(defaultFilters());
  private readonly _sort = signal<TradeSort>('recent');
  private readonly _density = signal<TradeDensity>('cozy');

  readonly items = this._items.asReadonly();
  readonly total = this._total.asReadonly();
  /** Agregados del filtro completo; no dependen de la página ni del orden. */
  readonly summary = this._summary.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly filters = this._filters.asReadonly();
  readonly sort = this._sort.asReadonly();
  readonly density = this._density.asReadonly();

  readonly page = computed(() => this._filters().page ?? 1);
  private readonly pageSize = computed(() => this._filters().pageSize ?? DEFAULT_PAGE_SIZE);
  private readonly offset = computed(() => (this.page() - 1) * this.pageSize());
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this._total() / this.pageSize())));
  readonly pageStart = computed(() => (this._items().length === 0 ? 0 : this.offset() + 1));
  readonly pageEnd = computed(() =>
    this._items().length === 0 ? 0 : this.offset() + this._items().length,
  );
  readonly hasPrevPage = computed(() => this.page() > 1);
  readonly hasNextPage = computed(() => this.page() < this.totalPages());

  /** La API ordena todo; esto solo reubica filas editadas localmente dentro de la página. */
  readonly sortedItems = computed(() => {
    const items = [...this._items()];
    switch (this._sort()) {
      case 'recent':
        return items.sort((a, b) => b.enteredAt.localeCompare(a.enteredAt));
      case 'oldest':
        return items.sort((a, b) => a.enteredAt.localeCompare(b.enteredAt));
      case 'best':
        return items.sort((a, b) => Number(b.net) - Number(a.net));
      case 'worst':
        return items.sort((a, b) => Number(a.net) - Number(b.net));
      default:
        return items;
    }
  });

  /** Cambia el orden y vuelve a la primera página; el llamador recarga con `loadPage`. */
  setSort(sort: TradeSort): void {
    this._sort.set(sort);
    this.setPage(1);
  }

  setDensity(density: TradeDensity): void {
    this._density.set(density);
  }

  /** Recarga la página actual y los agregados (cambio de filtros, alta o importación). */
  async load(): Promise<void> {
    await this._runLoad(() => Promise.all([this._fetchPage(), this._fetchSummary()]));
  }

  /** Recarga solo la página actual (cambio de página u orden). */
  async loadPage(): Promise<void> {
    await this._runLoad(() => this._fetchPage());
  }

  /**
   * Navega a una página acotada al rango disponible.
   * @param {number} page - Página deseada, base 1
   * @returns {Promise<void>}
   */
  async goToPage(page: number): Promise<void> {
    this.setPage(Math.min(Math.max(1, page), this.totalPages()));
    await this.loadPage();
  }

  setFilter<K extends keyof ClientTradeFilters>(key: K, value: ClientTradeFilters[K]): void {
    this._filters.update(curr => ({ ...curr, [key]: value, page: 1 }));
  }

  /** Reemplaza mes y rango a la vez: son excluyentes, no se pueden fijar por separado. */
  setPeriod(period: ITradePeriod): void {
    this._filters.update(curr => ({
      ...curr,
      month: period.month,
      from: period.from,
      to: period.to,
      page: 1,
    }));
  }

  /** Quita los filtros y vuelve al año en curso. */
  clearFilters(): void {
    this._filters.set(defaultFilters());
  }

  setPage(page: number): void {
    this._filters.update(curr => ({ ...curr, page }));
  }

  async create(dto: CreateTradeDto): Promise<Trade> {
    try {
      const created = await this.api.post<Trade>('trades', dto);
      await this.load();
      this.notify.success('Trade creado');
      return created;
    } catch (e) {
      this.notify.error(ApiClient.messageFromError(e), { title: 'No se pudo crear el trade' });
      throw e;
    }
  }

  async update(id: string, dto: UpdateTradeDto): Promise<Trade> {
    try {
      const updated = await this.api.patch<Trade>(`trades/${id}`, dto);
      this._items.update(curr => curr.map(t => (t.id === id ? updated : t)));
      this.notify.success('Trade actualizado');
      void this._refreshSummary();
      return updated;
    } catch (e) {
      this.notify.error(ApiClient.messageFromError(e), { title: 'No se pudo actualizar el trade' });
      throw e;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.api.delete(`trades/${id}`);
      this._items.update(curr => curr.filter(t => t.id !== id));
      this._total.update(n => Math.max(0, n - 1));
      this.notify.success('Trade eliminado');
      void this._refreshSummary();
      // Página vaciada con trades restantes: recarga la página válida más cercana.
      if (this._items().length === 0 && this._total() > 0) {
        await this.goToPage(this.page());
      }
    } catch (e) {
      this.notify.error(ApiClient.messageFromError(e), { title: 'No se pudo eliminar el trade' });
      throw e;
    }
  }

  async uploadMedia(tradeId: string, files: File[]): Promise<TradeMedia[]> {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    const created = await this.api.postForm<TradeMedia[]>(`trades/${tradeId}/media`, form);
    this._items.update(curr =>
      curr.map(t => (t.id === tradeId ? { ...t, media: [...t.media, ...created] } : t)),
    );
    return created;
  }

  async deleteMedia(tradeId: string, mediaId: string): Promise<void> {
    await this.api.delete(`trades/${tradeId}/media/${mediaId}`);
    this._items.update(curr =>
      curr.map(t =>
        t.id === tradeId ? { ...t, media: t.media.filter(m => m.id !== mediaId) } : t,
      ),
    );
  }

  exportCsvUrl(): string {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(this._buildParams())) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    }
    const qs = params.toString();
    return `/api/trades/export.csv${qs ? `?${qs}` : ''}`;
  }

  /**
   * Ejecuta una carga con indicador y manejo de error común.
   * @private
   * @param {() => Promise<unknown>} task - Peticiones a ejecutar
   * @returns {Promise<void>}
   */
  private async _runLoad(task: () => Promise<unknown>): Promise<void> {
    this._loading.set(true);
    this._error.set(null);
    try {
      await task();
    } catch (e) {
      const msg = ApiClient.messageFromError(e);
      this._error.set(msg);
      this.notify.error(msg, { title: 'No se pudieron cargar los trades' });
    } finally {
      this._loading.set(false);
    }
  }

  private async _fetchPage(): Promise<void> {
    const res = await this.api.get<TradeListResponse>('trades', this._buildParams());
    this._items.set(res.items);
    this._total.set(res.total);
  }

  private async _fetchSummary(): Promise<void> {
    this._summary.set(await this.api.get<TradeListSummary>('trades/summary', this._buildParams()));
  }

  /**
   * Refresca los agregados tras editar o borrar, sin mostrar el skeleton.
   * @private
   * @returns {Promise<void>}
   */
  private async _refreshSummary(): Promise<void> {
    try {
      await this._fetchSummary();
    } catch (e) {
      this.notify.error(ApiClient.messageFromError(e), {
        title: 'No se pudieron actualizar los totales',
      });
    }
  }

  private _buildParams(): Record<string, string | number | undefined> {
    const f = this._filters();
    const selected = this.accounts.selectedId();
    const accountId = selected && selected !== 'ALL' ? selected : undefined;
    return {
      accountId,
      instrumentId: f.instrumentId,
      tradeTypeId: f.tradeTypeId,
      emotion: f.emotion,
      direction: f.direction,
      exitReason: f.exitReason,
      month: f.month,
      from: f.from,
      to: f.to,
      page: f.page,
      pageSize: f.pageSize,
      sort: this._sort(),
    };
  }
}

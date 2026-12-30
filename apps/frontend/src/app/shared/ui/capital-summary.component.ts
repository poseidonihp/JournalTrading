import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { CapitalYear } from '@journal/shared-types';
import { AccountsStore } from '../../core/accounts/accounts.store';
import { formatUsd } from '../format';

const percentFactor = 100;

/**
 * Capital de un año para la cuenta seleccionada, o la suma de todas.
 * La variación se mide contra apertura + aportes − retiros de ese año, así que
 * inyectar dinero sube el saldo sin aparecer como ganancia.
 */
@Component({
  selector: 'journal-capital-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.display]': "accountCount() > 0 ? 'block' : 'none'",
  },
  templateUrl: './capital-summary.component.html',
  styleUrl: './capital-summary.component.scss',
})
export class CapitalSummaryComponent {
  readonly capital = input.required<CapitalYear>();

  private readonly accounts = inject(AccountsStore);

  protected readonly formatUsd = formatUsd;

  protected readonly accountCount = computed(() => this.accounts.accounts().length);

  /** Un año pasado muestra el saldo de su cierre; los demás, el de hoy. */
  protected readonly balanceLabel = computed(() => {
    const { year } = this.capital();
    return year < new Date().getFullYear() ? `Capital al cierre de ${year}` : 'Capital actual';
  });

  protected readonly flows = computed(
    () => Number(this.capital().deposits) - Number(this.capital().withdrawals),
  );
  protected readonly flowsLabel = computed(() => CapitalSummaryComponent._signed(this.flows()));
  protected readonly flowsTooltip = computed(
    () =>
      `Aportes ${formatUsd(this.capital().deposits)} · Retiros ${formatUsd(this.capital().withdrawals)}`,
  );

  protected readonly change = computed(() => Number(this.capital().net));
  protected readonly changeLabel = computed(() => {
    const amount = CapitalSummaryComponent._signed(this.change());
    const base = Number(this.capital().base);
    if (base === 0) {
      return amount;
    }
    const percent = (this.change() / base) * percentFactor;
    const sign = percent > 0 ? '+' : '';
    return `${amount} · ${sign}${percent.toFixed(2)}%`;
  });

  protected readonly scopeLabel = computed(() => {
    const { year } = this.capital();
    if (this.accounts.selectedId() !== 'ALL') {
      return `${this.accounts.selected()?.name ?? ''} · ${year}`;
    }
    const count = this.accountCount();
    return `${count === 1 ? '1 cuenta' : `${count} cuentas`} · ${year}`;
  });

  protected readonly balanceTooltip =
    'Apertura más aportes, menos retiros, más el neto del año después del fee de data';
  protected readonly openingTooltip = 'Saldo con el que empezó el año';
  protected readonly changeTooltip = 'Neto del año sobre apertura + aportes − retiros';

  /**
   * Importe en USD con signo explícito cuando es positivo.
   * @private
   * @param {number} value - Importe
   * @returns {string}
   */
  private static _signed(value: number): string {
    return value > 0 ? `+${formatUsd(value)}` : formatUsd(value);
  }
}

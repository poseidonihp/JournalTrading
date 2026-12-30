import type { CapitalYear } from '@journal/shared-types';
import {
  Prisma,
  type Account as PrismaAccount,
  type CapitalMovement as PrismaCapitalMovement,
  type CapitalMovementType,
} from '../../prisma/client';

type CapitalMovementRow = Pick<PrismaCapitalMovement, 'type' | 'amount' | 'occurredAt'>;

/** Límites UTC de un año: inicio inclusivo y fin exclusivo. */
export interface IYearWindow {
  start: Date;
  end: Date;
}

/** Datos crudos de las cuentas en alcance; los netos ya descuentan el fee de data. */
export interface ICapitalYearInput {
  /** Cuentas que ya existían al cierre del año, según su capital inicial o su actividad. */
  accounts: ReadonlyArray<Pick<PrismaAccount, 'initialBalance'>>;
  /** Movimientos que ya cuentan en el año, incluidos los de años anteriores. */
  movements: readonly CapitalMovementRow[];
  netBeforeYear: Prisma.Decimal;
  netInYear: Prisma.Decimal;
}

const moneyDecimals = 2;
const zero = new Prisma.Decimal(0);

/**
 * Límites UTC de un año calendario.
 * @param {number} year - Año
 * @returns {IYearWindow}
 */
export function yearWindow(year: number): IYearWindow {
  return { start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year + 1, 0, 1)) };
}

/**
 * Cuentas cuyo capital inicial ya cuenta al cierre de un año.
 * Con actividad anterior a su fecha cuenta igual, o el capital saltaría entre años.
 * @param {Date} end - Fin exclusivo del año
 * @returns {Prisma.AccountWhereInput}
 */
export function openedBefore(end: Date): Prisma.AccountWhereInput {
  return {
    OR: [
      { initialBalanceAt: null },
      { initialBalanceAt: { lt: end } },
      { trades: { some: { enteredAt: { lt: end } } } },
      { capitalMovements: { some: { occurredAt: { lt: end } } } },
      { dataFeeCharges: { some: { periodStart: { lt: end } } } },
    ],
  };
}

/**
 * Hasta cuándo cuentan los movimientos: hoy en el año en curso, o el cierre.
 * Un año futuro incluye lo programado, porque es el que se está preparando.
 * @param {IYearWindow} range - Límites del año
 * @param {Date} now - Momento de la consulta
 * @returns {Prisma.DateTimeFilter}
 */
export function countedMovements({ start, end }: IYearWindow, now: Date): Prisma.DateTimeFilter {
  return now >= start && now < end ? { lte: now } : { lt: end };
}

/**
 * Capital de un año: con cuánto abre, qué se aportó y con cuánto cierra.
 * Lo que ocurra en años posteriores no lo modifica.
 * @param {number} year - Año a resumir
 * @param {ICapitalYearInput} input - Cuentas, movimientos y netos en alcance
 * @returns {CapitalYear}
 */
export function summarizeCapitalYear(year: number, input: ICapitalYearInput): CapitalYear {
  const { start, end } = yearWindow(year);
  const previous = input.movements.filter(movement => movement.occurredAt < start);
  const current = input.movements.filter(
    movement => movement.occurredAt >= start && movement.occurredAt < end,
  );
  const initial = input.accounts.reduce(
    (total, account) => total.plus(account.initialBalance),
    zero,
  );

  const opening = initial
    .plus(totalOf(previous, 'DEPOSIT'))
    .minus(totalOf(previous, 'WITHDRAWAL'))
    .plus(input.netBeforeYear);
  const deposits = totalOf(current, 'DEPOSIT');
  const withdrawals = totalOf(current, 'WITHDRAWAL');
  const base = opening.plus(deposits).minus(withdrawals);

  return {
    openingBalance: toMoney(opening),
    deposits: toMoney(deposits),
    withdrawals: toMoney(withdrawals),
    base: toMoney(base),
    net: toMoney(input.netInYear),
    closingBalance: toMoney(base.plus(input.netInYear)),
    year,
  };
}

/**
 * Suma los movimientos de un tipo.
 * @param {readonly CapitalMovementRow[]} movements - Movimientos a sumar
 * @param {CapitalMovementType} type - Aporte o retiro
 * @returns {Prisma.Decimal}
 */
function totalOf(
  movements: readonly CapitalMovementRow[],
  type: CapitalMovementType,
): Prisma.Decimal {
  return movements
    .filter(movement => movement.type === type)
    .reduce((total, movement) => total.plus(movement.amount), zero);
}

/**
 * Formatea un importe con dos decimales para el contrato.
 * @param {Prisma.Decimal} value - Importe
 * @returns {string}
 */
function toMoney(value: Prisma.Decimal): string {
  return value.toFixed(moneyDecimals);
}

import { classifyTradeResult, type TradeListSummary } from '@journal/shared-types';
import { Prisma, type Trade as PrismaTrade } from '../../prisma/client';

/** Campos mínimos de un trade para calcular el resumen del listado. */
export type TradeSummaryRow = Pick<PrismaTrade, 'enteredAt' | 'net' | 'pointsTotal'>;

const moneyDecimals = 2;
// Largo de `YYYY-MM-DD` al inicio de un ISO string.
const isoDateLength = 10;
const zero = new Prisma.Decimal(0);

/**
 * Resume el conjunto filtrado completo con las fórmulas que usaba la página.
 * No depende del orden de las filas.
 * @param {readonly TradeSummaryRow[]} rows - Trades del filtro, sin paginar
 * @returns {TradeListSummary}
 */
export function summarizeTrades(rows: readonly TradeSummaryRow[]): TradeListSummary {
  const winnerNets = netsWithResult(rows, 'WIN');
  const loserNets = netsWithResult(rows, 'LOSS');
  const netByDay = netByUtcDay(rows);
  const enteredTimes = rows.map(row => row.enteredAt.getTime()).sort((left, right) => left - right);
  return {
    trades: rows.length,
    winners: winnerNets.length,
    losers: loserNets.length,
    breakEven: rows.length - winnerNets.length - loserNets.length,
    netTotal: toMoney(sumOf(rows.map(row => row.net))),
    winnersNet: toMoney(sumOf(winnerNets)),
    losersNet: toMoney(sumOf(loserNets)),
    bestNet: toMoney(winnerNets.reduce((best, net) => (net.gt(best) ? net : best), zero)),
    worstNet: toMoney(loserNets.reduce((worst, net) => (net.lt(worst) ? net : worst), zero)),
    activeDays: netByDay.size,
    firstEnteredAt: isoAt(enteredTimes.at(0)),
    lastEnteredAt: isoAt(enteredTimes.at(-1)),
    equityCurve: cumulativeCurve(netByDay).map(toMoney),
  };
}

/**
 * Netos de los trades con el resultado indicado (BE según `classifyTradeResult`).
 * @param {readonly TradeSummaryRow[]} rows - Trades del filtro
 * @param {'WIN' | 'LOSS'} result - Resultado buscado
 * @returns {Prisma.Decimal[]}
 */
function netsWithResult(
  rows: readonly TradeSummaryRow[],
  result: 'WIN' | 'LOSS',
): Prisma.Decimal[] {
  return rows
    .filter(row => classifyTradeResult(row.pointsTotal.toNumber()) === result)
    .map(row => row.net);
}

/**
 * Agrupa el neto por día UTC de entrada, igual que el calendario.
 * @param {readonly TradeSummaryRow[]} rows - Trades del filtro
 * @returns {Map<string, Prisma.Decimal>} Neto por `YYYY-MM-DD`
 */
function netByUtcDay(rows: readonly TradeSummaryRow[]): Map<string, Prisma.Decimal> {
  const netByDay = new Map<string, Prisma.Decimal>();
  for (const row of rows) {
    const day = row.enteredAt.toISOString().slice(0, isoDateLength);
    netByDay.set(day, (netByDay.get(day) ?? zero).plus(row.net));
  }
  return netByDay;
}

/**
 * Neto acumulado al cierre de cada día, en orden cronológico y precedido por cero.
 * @param {Map<string, Prisma.Decimal>} netByDay - Neto por día UTC
 * @returns {Prisma.Decimal[]}
 */
function cumulativeCurve(netByDay: Map<string, Prisma.Decimal>): Prisma.Decimal[] {
  const curve = [zero];
  let cumulative = zero;
  for (const day of [...netByDay.keys()].sort((left, right) => left.localeCompare(right))) {
    cumulative = cumulative.plus(netByDay.get(day) ?? zero);
    curve.push(cumulative);
  }
  return curve;
}

/**
 * Convierte un instante en milisegundos a ISO, o null si no existe.
 * @param {number | undefined} time - Milisegundos desde epoch
 * @returns {string | null}
 */
function isoAt(time: number | undefined): string | null {
  return time === undefined ? null : new Date(time).toISOString();
}

/**
 * Suma exacta de importes decimales.
 * @param {readonly Prisma.Decimal[]} values - Importes
 * @returns {Prisma.Decimal}
 */
function sumOf(values: readonly Prisma.Decimal[]): Prisma.Decimal {
  return values.reduce((total, value) => total.plus(value), zero);
}

/**
 * Formatea un importe con dos decimales para el contrato.
 * @param {Prisma.Decimal} value - Importe
 * @returns {string}
 */
function toMoney(value: Prisma.Decimal): string {
  return value.toFixed(moneyDecimals);
}

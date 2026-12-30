import { Prisma } from '../../prisma/client';
import { mentorMinimumSample, type MentorExecution, type TradeResult } from '@journal/shared-types';
import { classify, money, percentOf, round2, zero, type IDigestTrade } from './digest.stats';

/** R a partir del cual una pérdida excedió el stop; deja margen al deslizamiento. */
const stopExceededR = -1.1;

/** Trade con riesgo medible y su resultado en R. */
interface IRiskedTrade {
  trade: IDigestTrade;
  risk: Prisma.Decimal;
  r: number;
}

/**
 * Riesgo inicial en puntos: distancia entre la entrada y el stop planeado.
 * @param {IDigestTrade} trade - Trade a medir
 * @returns {Prisma.Decimal | null} null si falta un precio o el stop no protege
 */
export function initialRiskPoints(trade: IDigestTrade): Prisma.Decimal | null {
  const { entryPrice, plannedStop } = trade;
  if (!entryPrice || !plannedStop) {
    return null;
  }
  const risk =
    trade.direction === 'LONG' ? entryPrice.minus(plannedStop) : plannedStop.minus(entryPrice);
  return risk.gt(0) ? risk : null;
}

/**
 * Recorrido a favor en puntos, si es coherente con el resultado.
 * @param {IDigestTrade} trade - Trade a medir
 * @returns {Prisma.Decimal | null} null si falta o es menor que lo ganado
 */
export function favorableExcursion(trade: IDigestTrade): Prisma.Decimal | null {
  const { mfe, pointsTotal } = trade;
  return mfe && mfe.gte(0) && mfe.gte(pointsTotal) ? mfe : null;
}

/**
 * Recorrido en contra en puntos, si es coherente con el resultado.
 * @param {IDigestTrade} trade - Trade a medir
 * @returns {Prisma.Decimal | null} null si falta o es menor que lo perdido
 */
export function adverseExcursion(trade: IDigestTrade): Prisma.Decimal | null {
  const { mae, pointsTotal } = trade;
  return mae && mae.gte(0) && mae.gte(pointsTotal.negated()) ? mae : null;
}

/**
 * Resultado en múltiplos del riesgo inicial. No depende de los contratos.
 * @param {IDigestTrade} trade - Trade a medir
 * @returns {number | null} null si no hay riesgo medible
 */
export function rMultiple(trade: IDigestTrade): number | null {
  const risk = initialRiskPoints(trade);
  return risk && trade.pointsTotal.div(risk).toNumber();
}

/**
 * Parte del recorrido a favor que se quedó el trade, de 0 a 100.
 * @param {IDigestTrade} trade - Trade a medir
 * @returns {number | null} null si no hubo recorrido a favor medible
 */
export function mfeCapturePct(trade: IDigestTrade): number | null {
  const mfe = favorableExcursion(trade);
  if (!mfe || mfe.eq(0)) {
    return null;
  }
  return percentOf(Prisma.Decimal.max(trade.pointsTotal, zero).toNumber(), mfe.toNumber());
}

/**
 * Métricas de ejecución de la evidencia, con la cobertura de cada dato.
 * @param {readonly IDigestTrade[]} trades - Trades de la evidencia
 * @returns {MentorExecution}
 */
export function buildExecution(trades: readonly IDigestTrade[]): MentorExecution {
  const risked = trades.flatMap(trade => {
    const risk = initialRiskPoints(trade);
    return risk ? [{ r: trade.pointsTotal.div(risk).toNumber(), trade, risk }] : [];
  });
  return {
    coverage: {
      trades: trades.length,
      withRisk: risked.length,
      withTarget: risked.filter(item => plannedReward(item) !== null).length,
      withMae: trades.filter(trade => adverseExcursion(trade) !== null).length,
      withMfe: trades.filter(trade => favorableExcursion(trade) !== null).length,
    },
    risk: buildRisk(risked),
    excursion: buildExcursion(trades),
  };
}

/**
 * Riesgo asumido y resultado en R.
 * @param {readonly IRiskedTrade[]} risked - Trades con riesgo medible
 * @returns {MentorExecution['risk']} null sin muestra suficiente
 */
function buildRisk(risked: readonly IRiskedTrade[]): MentorExecution['risk'] {
  const avgR = averageWithSample(risked.map(item => item.r));
  if (avgR === null) {
    return null;
  }
  const amounts = risked.map(({ trade, risk }) =>
    risk.times(trade.pointValueSnapshot).times(trade.contracts),
  );
  const total = amounts.reduce((sum, amount) => sum.plus(amount), zero);
  const resultsOf = (result: string): number[] =>
    risked.filter(item => classify(item.trade.pointsTotal) === result).map(item => item.r);
  return {
    avgWinR: average(resultsOf('WIN')),
    avgLossR: average(resultsOf('LOSS')),
    avgPlannedReward: averageWithSample(
      risked.map(plannedReward).filter(reward => reward !== null),
    ),
    stopsExceeded: risked.filter(item => item.r < stopExceededR).length,
    avgRiskMoney: money(total.div(amounts.length)),
    maxRiskMoney: money(Prisma.Decimal.max(...amounts)),
    avgR,
  };
}

/**
 * Recorrido a favor y en contra de ganadores y perdedores.
 * Cada métrica usa los trades que tienen su dato: MFE y MAE no se exigen juntos.
 * @param {readonly IDigestTrade[]} trades - Trades de la evidencia
 * @returns {MentorExecution['excursion']} null sin muestra de ninguno de los dos
 */
function buildExcursion(trades: readonly IDigestTrade[]): MentorExecution['excursion'] {
  const withMfe = measuredBy(trades, favorableExcursion);
  const withMae = measuredBy(trades, adverseExcursion);
  if (!withMfe && !withMae) {
    return null;
  }
  const losers = withMfe && withResult(withMfe, 'LOSS');
  return {
    winnersCapturePct:
      withMfe &&
      average(
        withResult(withMfe, 'WIN')
          .map(mfeCapturePct)
          .filter(pct => pct !== null),
      ),
    avgMaeWinners: withMae && averageMae(withResult(withMae, 'WIN')),
    avgMaeLosers: withMae && averageMae(withResult(withMae, 'LOSS')),
    losers: losers && losers.length,
    losersOnceGreen:
      losers &&
      losers.filter(trade => favorableExcursion(trade)?.gte(trade.pointsTotal.abs())).length,
  };
}

/** Trades que tienen el recorrido pedido, o null si no llegan a la muestra mínima. */
function measuredBy(
  trades: readonly IDigestTrade[],
  excursionOf: (trade: IDigestTrade) => Prisma.Decimal | null,
): IDigestTrade[] | null {
  const measured = trades.filter(trade => excursionOf(trade) !== null);
  return measured.length < mentorMinimumSample ? null : measured;
}

function withResult(trades: readonly IDigestTrade[], result: TradeResult): IDigestTrade[] {
  return trades.filter(trade => classify(trade.pointsTotal) === result);
}

function averageMae(trades: readonly IDigestTrade[]): number | null {
  return average(trades.flatMap(trade => adverseExcursion(trade)?.toNumber() ?? []));
}

/** Beneficio planeado por unidad de riesgo; null si el target no está a favor. */
function plannedReward({ trade, risk }: IRiskedTrade): number | null {
  const { entryPrice, plannedTarget } = trade;
  if (!entryPrice || !plannedTarget) {
    return null;
  }
  const reward =
    trade.direction === 'LONG' ? plannedTarget.minus(entryPrice) : entryPrice.minus(plannedTarget);
  return reward.gt(0) ? reward.div(risk).toNumber() : null;
}

function average(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return round2(values.reduce((total, value) => total + value, 0) / values.length);
}

/** Promedio que exige la misma muestra mínima que un bucket de confianza media. */
function averageWithSample(values: readonly number[]): number | null {
  return values.length < mentorMinimumSample ? null : average(values);
}

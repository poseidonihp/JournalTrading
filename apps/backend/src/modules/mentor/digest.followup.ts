import {
  mentorFollowUpMinimumTrades,
  type MentorBucket,
  type MentorDimension,
  type MentorFollowUp,
  type MentorFollowUpStats,
  type MentorFollowUpStatus,
  type MentorPreviousAdvice,
  type MentorRef,
  type MentorRuleIntent,
} from '@journal/shared-types';
import { buildDimensions } from './digest.dimensions';
import { upgradeDigest } from './digest.legacy';
import { money, percentOf, zero, type IDigestTrade } from './digest.stats';

/** Una regla de evitar se cumple si el peso del grupo cae a esta fracción. */
const avoidedFraction = 0.5;
/** Una regla de priorizar también se cumple si el grupo ya es casi todo. */
const preferredSharePct = 90;
/** Una regla de priorizar queda a medias si el grupo conserva esta fracción. */
const preferredPartialFraction = 0.8;

/** Informe anterior tal como sale de Prisma, con sus columnas JSON crudas. */
export interface IPreviousReport {
  id: string;
  periodLabel: string;
  advice: unknown;
  digest: unknown;
}

/** Consejo guardado; los de la versión 1 no traen `intent`. */
interface IStoredAdvice {
  diagnosis?: { text?: string };
  rules?: { text?: string; refs?: MentorRef[]; intent?: MentorRuleIntent }[];
  focus?: { text?: string };
}

/**
 * Reduce el informe anterior a lo que el mentor necesita recordar de él.
 * @param {IPreviousReport | null} report - Informe anterior
 * @returns {MentorPreviousAdvice | null}
 */
export function toPreviousAdvice(report: IPreviousReport | null): MentorPreviousAdvice | null {
  const advice = storedAdvice(report);
  if (!report || !advice) {
    return null;
  }
  return {
    reportId: report.id,
    periodLabel: report.periodLabel,
    diagnosis: advice.diagnosis?.text ?? '',
    rules: (advice.rules ?? []).map(rule => rule.text ?? '').filter(Boolean),
    focus: advice.focus?.text ?? '',
  };
}

/**
 * Compara cada regla del informe anterior con lo que pasó en el periodo.
 * @param {IPreviousReport | null} report - Informe anterior
 * @param {readonly IDigestTrade[]} trades - Trades del periodo, sin evidencia previa
 * @returns {MentorFollowUp[]} Sólo las reglas que citan un grupo medible
 */
export function buildFollowUp(
  report: IPreviousReport | null,
  trades: readonly IDigestTrade[],
): MentorFollowUp[] {
  const rules = storedAdvice(report)?.rules ?? [];
  if (!report || rules.length === 0 || trades.length === 0) {
    return [];
  }
  const previousDimensions = upgradeDigest(report.digest).dimensions;
  const currentDimensions = buildDimensions(trades);
  return rules.flatMap(rule => {
    const ref = rule.refs?.find(item => findBucket(previousDimensions, item));
    const bucket = ref && findBucket(previousDimensions, ref);
    if (!ref || !bucket) {
      return [];
    }
    const intent = rule.intent ?? 'OTHER';
    const before = statsOf(previousDimensions, ref);
    // Sin la dimensión en el periodo falta el dato: no es que el grupo bajara a cero.
    const after = findDimension(currentDimensions, ref) && statsOf(currentDimensions, ref);
    const { dimensionId, bucketKey } = ref;
    return [
      {
        rule: rule.text ?? '',
        label: bucket.label,
        dimensionLabel: findDimension(previousDimensions, ref)?.label ?? dimensionId,
        status: after
          ? followUpStatus(intent, before.tradesPct, after.tradesPct, trades.length)
          : 'UNKNOWN',
        intent,
        dimensionId,
        bucketKey,
        before,
        after,
      },
    ];
  });
}

/**
 * Cumplimiento según cuánto cambió el peso del grupo en la operativa.
 * @param {MentorRuleIntent} intent - Qué pedía la regla
 * @param {number} beforePct - Peso del grupo cuando se escribió
 * @param {number} afterPct - Peso del grupo en el periodo
 * @param {number} trades - Trades del periodo
 * @returns {MentorFollowUpStatus}
 */
export function followUpStatus(
  intent: MentorRuleIntent,
  beforePct: number,
  afterPct: number,
  trades: number,
): MentorFollowUpStatus {
  if (intent === 'OTHER' || trades < mentorFollowUpMinimumTrades) {
    return 'UNKNOWN';
  }
  if (intent === 'PREFER') {
    return preferStatus(beforePct, afterPct);
  }
  if (afterPct <= beforePct * avoidedFraction) {
    return 'KEPT';
  }
  return afterPct < beforePct ? 'PARTIAL' : 'BROKEN';
}

/** Una bajada leve del grupo priorizado es ruido de muestra, no un incumplimiento. */
function preferStatus(beforePct: number, afterPct: number): MentorFollowUpStatus {
  if (afterPct >= beforePct || afterPct >= preferredSharePct) {
    return 'KEPT';
  }
  return afterPct >= beforePct * preferredPartialFraction ? 'PARTIAL' : 'BROKEN';
}

function storedAdvice(report: IPreviousReport | null): IStoredAdvice | null {
  const advice = report?.advice;
  return advice && typeof advice === 'object' ? advice : null;
}

function findDimension(
  dimensions: readonly MentorDimension[],
  ref: MentorRef,
): MentorDimension | null {
  return dimensions.find(dimension => dimension.id === ref.dimensionId) ?? null;
}

function findBucket(dimensions: readonly MentorDimension[], ref: MentorRef): MentorBucket | null {
  const buckets = findDimension(dimensions, ref)?.buckets;
  return buckets?.find(bucket => bucket.key === ref.bucketKey) ?? null;
}

/** Peso y resultado del grupo; ausente de una dimensión medida son cero trades. */
function statsOf(dimensions: readonly MentorDimension[], ref: MentorRef): MentorFollowUpStats {
  const buckets = findDimension(dimensions, ref)?.buckets ?? [];
  const total = buckets.reduce((sum, bucket) => sum + bucket.trades, 0);
  const bucket = findBucket(dimensions, ref);
  const trades = bucket?.trades ?? 0;
  return {
    tradesPct: percentOf(trades, total) ?? 0,
    netBeforeDataFees: bucket?.netBeforeDataFees ?? money(zero),
    expectancy: bucket?.expectancy ?? money(zero),
    trades,
  };
}

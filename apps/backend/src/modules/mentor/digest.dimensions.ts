import {
  enumLabels,
  mentorDimensionLabels,
  mentorUnreviewedBucketKey,
  type Emotion,
  type ExitReason,
  type MentorDimension,
  type TradeDirection,
} from '@journal/shared-types';
import {
  fixedOrder,
  numericOrder,
  buildDimension,
  type IDimensionDefinition,
} from './digest.segments';
import { mfeCapturePct, rMultiple } from './digest.execution';
import type { IDigestTrade } from './digest.stats';

const secondsPerMinute = 60;
const durationOneMinute = secondsPerMinute;
const durationFiveMinutes = 5 * secondsPerMinute;
const durationFifteenMinutes = 15 * secondsPerMinute;
const durationSixtyMinutes = 60 * secondsPerMinute;
const hourDigits = 2;

/** Etiquetas de los tramos de contratos; las fronteras no se solapan. */
const contractBuckets = ['1', '2', '3', '4-5', '6-10', '11+'] as const;
const contractsThreeMax = 3;
const contractsFiveMax = 5;
const contractsTenMax = 10;

/** Tramos de duración, semiabiertos por la derecha. */
const durationBuckets = ['LT_1M', 'M1_5', 'M5_15', 'M15_60', 'GTE_60M'] as const;
const durationLabels: Record<string, string> = {
  LT_1M: 'Menos de 1 min',
  M1_5: '1–5 min',
  M5_15: '5–15 min',
  M15_60: '15–60 min',
  GTE_60M: '60 min o más',
};

const ordinalBuckets = ['1', '2', '3', '4', '5', '6+'] as const;
const ordinalSixPlus = 6;

const priorOutcomeBuckets = [
  'FIRST_OF_DAY',
  'AFTER_WIN',
  'AFTER_ONE_LOSS',
  'AFTER_TWO_PLUS_LOSSES',
] as const;
const priorOutcomeLabels: Record<string, string> = {
  FIRST_OF_DAY: 'Primero del día',
  AFTER_WIN: 'Tras ganar o scratch',
  AFTER_ONE_LOSS: 'Tras una pérdida',
  AFTER_TWO_PLUS_LOSSES: 'Tras dos o más pérdidas',
};

/** Tramos del resultado en R, del peor al mejor. */
const rBuckets = ['LT_M1', 'M1_0', 'P0_1', 'P1_2', 'GTE_2', mentorUnreviewedBucketKey] as const;
const rLabels: Record<string, string> = {
  LT_M1: 'Peor que −1R',
  M1_0: 'Entre −1R y 0R',
  P0_1: 'Entre 0R y 1R',
  P1_2: 'Entre 1R y 2R',
  GTE_2: '2R o más',
  [mentorUnreviewedBucketKey]: 'Sin stop registrado',
};
const doubleRiskR = 2;

/** Tramos del recorrido a favor que se quedó el trade. */
const captureBuckets = ['NONE', 'LT_50', 'P50_80', 'GTE_80', mentorUnreviewedBucketKey] as const;
const captureLabels: Record<string, string> = {
  NONE: 'Estuvo a favor y no ganó',
  LT_50: 'Se quedó menos del 50 %',
  P50_80: 'Se quedó del 50 % al 80 %',
  GTE_80: 'Se quedó el 80 % o más',
  [mentorUnreviewedBucketKey]: 'Sin MFE registrado',
};
const captureHalfPct = 50;
const captureMostPct = 80;

const weekdayLabels = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const unreviewedLabel = 'Sin revisar (importado)';

/** Dimensiones que dependen de precios o excursiones, que son opcionales. */
const executionDimensions: ReadonlySet<string> = new Set(['R_RESULT', 'MFE_CAPTURE']);

/**
 * Un trade importado por CSV no aporta observación de emoción ni de salida:
 * `imports.service.ts` les asigna CONFIDENT y MANUAL como relleno.
 * @param {IDigestTrade} trade - Trade a evaluar
 * @returns {boolean}
 */
function isUnreviewed(trade: IDigestTrade): boolean {
  return trade.source !== 'MANUAL';
}

function tramoContratos(contracts: number): string {
  if (contracts <= contractsThreeMax) {
    return String(contracts);
  }
  if (contracts <= contractsFiveMax) {
    return '4-5';
  }
  return contracts <= contractsTenMax ? '6-10' : '11+';
}

function tramoDuracion(seconds: number): string {
  if (seconds < durationOneMinute) {
    return 'LT_1M';
  }
  if (seconds < durationFiveMinutes) {
    return 'M1_5';
  }
  if (seconds < durationFifteenMinutes) {
    return 'M5_15';
  }
  return seconds < durationSixtyMinutes ? 'M15_60' : 'GTE_60M';
}

function tramoR(r: number | null): string {
  if (r === null) {
    return mentorUnreviewedBucketKey;
  }
  if (r < 0) {
    return r < -1 ? 'LT_M1' : 'M1_0';
  }
  if (r < 1) {
    return 'P0_1';
  }
  return r < doubleRiskR ? 'P1_2' : 'GTE_2';
}

function tramoCaptura(capturePct: number | null): string {
  if (capturePct === null) {
    return mentorUnreviewedBucketKey;
  }
  if (capturePct === 0) {
    return 'NONE';
  }
  if (capturePct < captureHalfPct) {
    return 'LT_50';
  }
  return capturePct < captureMostPct ? 'P50_80' : 'GTE_80';
}

/**
 * Las definiciones de corte. Cada una es una partición: todo trade cae en
 * exactamente un bucket.
 * @returns {IDimensionDefinition[]}
 */
export function dimensionDefinitions(): IDimensionDefinition[] {
  return [
    {
      id: 'TRADE_TYPE',
      label: mentorDimensionLabels.TRADE_TYPE,
      actionable: true,
      bucketOf: trade => trade.tradeTypeId,
      labelOf: () => '',
    },
    {
      id: 'EMOTION',
      label: mentorDimensionLabels.EMOTION,
      actionable: true,
      bucketOf: trade => (isUnreviewed(trade) ? mentorUnreviewedBucketKey : trade.emotion),
      labelOf: key =>
        key === mentorUnreviewedBucketKey
          ? unreviewedLabel
          : (enumLabels.emotion[key as Emotion] ?? key),
      order: fixedOrder([...Object.keys(enumLabels.emotion), mentorUnreviewedBucketKey]),
    },
    {
      id: 'EXIT_REASON',
      label: mentorDimensionLabels.EXIT_REASON,
      actionable: false,
      bucketOf: trade => (isUnreviewed(trade) ? mentorUnreviewedBucketKey : trade.exitReason),
      labelOf: key =>
        key === mentorUnreviewedBucketKey
          ? unreviewedLabel
          : (enumLabels.exitReason[key as ExitReason] ?? key),
      order: fixedOrder([...Object.keys(enumLabels.exitReason), mentorUnreviewedBucketKey]),
    },
    {
      id: 'DIRECTION',
      label: mentorDimensionLabels.DIRECTION,
      actionable: true,
      bucketOf: trade => trade.direction,
      labelOf: key => enumLabels.direction[key as TradeDirection] ?? key,
      order: fixedOrder(Object.keys(enumLabels.direction)),
    },
    {
      id: 'INSTRUMENT',
      label: mentorDimensionLabels.INSTRUMENT,
      actionable: true,
      bucketOf: trade => trade.instrumentSymbol,
      labelOf: key => key,
    },
    {
      id: 'HOUR',
      label: mentorDimensionLabels.HOUR,
      actionable: true,
      bucketOf: trade => String(trade.enteredAt.getUTCHours()),
      labelOf: key => `${key.padStart(hourDigits, '0')}:00`,
      order: numericOrder,
    },
    {
      id: 'WEEKDAY',
      label: mentorDimensionLabels.WEEKDAY,
      actionable: true,
      bucketOf: trade => String(trade.enteredAt.getUTCDay()),
      labelOf: key => weekdayLabels[Number(key)] ?? key,
      order: numericOrder,
    },
    {
      id: 'CONTRACTS',
      label: mentorDimensionLabels.CONTRACTS,
      actionable: true,
      bucketOf: trade => tramoContratos(trade.contracts),
      labelOf: key => `${key} contratos`,
      order: fixedOrder(contractBuckets),
    },
    {
      id: 'DURATION',
      label: mentorDimensionLabels.DURATION,
      actionable: false,
      bucketOf: trade => tramoDuracion(trade.durationSeconds),
      labelOf: key => durationLabels[key] ?? key,
      order: fixedOrder(durationBuckets),
    },
    {
      id: 'TRADE_ORDINAL',
      label: mentorDimensionLabels.TRADE_ORDINAL,
      actionable: true,
      bucketOf: trade => (trade.ordinalOfDay >= ordinalSixPlus ? '6+' : String(trade.ordinalOfDay)),
      labelOf: key => (key === '6+' ? 'Sexto o posterior del día' : `Trade #${key} del día`),
      order: fixedOrder(ordinalBuckets),
    },
    {
      id: 'PRIOR_OUTCOME',
      label: mentorDimensionLabels.PRIOR_OUTCOME,
      actionable: true,
      bucketOf: trade => trade.priorOutcome,
      labelOf: key => priorOutcomeLabels[key] ?? key,
      order: fixedOrder(priorOutcomeBuckets),
    },
    {
      id: 'R_RESULT',
      label: mentorDimensionLabels.R_RESULT,
      actionable: false,
      bucketOf: trade => tramoR(rMultiple(trade)),
      labelOf: key => rLabels[key] ?? key,
      order: fixedOrder(rBuckets),
    },
    {
      id: 'MFE_CAPTURE',
      label: mentorDimensionLabels.MFE_CAPTURE,
      actionable: false,
      bucketOf: trade => tramoCaptura(mfeCapturePct(trade)),
      labelOf: key => captureLabels[key] ?? key,
      order: fixedOrder(captureBuckets),
    },
  ];
}

/**
 * Construye las dimensiones; las de ejecución se omiten si nadie registró el dato.
 * Los tipos de trade llevan el nombre que les puso el usuario.
 * @param {readonly IDigestTrade[]} trades - Trades del periodo
 * @returns {MentorDimension[]}
 */
export function buildDimensions(trades: readonly IDigestTrade[]): MentorDimension[] {
  const tradeTypeNames = new Map(trades.map(trade => [trade.tradeTypeId, trade.tradeTypeName]));
  const dimensions = dimensionDefinitions().map(definition => {
    const resolved: IDimensionDefinition =
      definition.id === 'TRADE_TYPE'
        ? { ...definition, labelOf: key => tradeTypeNames.get(key) ?? key }
        : definition;
    return buildDimension(resolved, trades);
  });
  return dimensions.filter(
    dimension => !executionDimensions.has(dimension.id) || hasReviewedBucket(dimension),
  );
}

function hasReviewedBucket(dimension: MentorDimension): boolean {
  return dimension.buckets.some(bucket => bucket.key !== mentorUnreviewedBucketKey);
}

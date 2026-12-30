import { describe, expect, it } from 'vitest';
import { Prisma } from '../../prisma/client';
import { mentorAdviceLimits, mentorUnreviewedBucketKey } from '@journal/shared-types';
import { buildBehavior, buildEliminateCandidates, buildOverall } from './digest.behavior';
import { buildDimensions } from './digest.dimensions';
import { confidenceOf } from './digest.segments';
import { dateKeyUtc, profitFactorOf, winRateOf, zero } from './digest.stats';
import { evidenceLabel, resolvePeriod, resolvePreviousRange, resolveRange } from './digest.period';
import { buildExecution } from './digest.execution';
import { buildFollowUp, followUpStatus, toPreviousAdvice } from './digest.followup';
import { buildDataGaps } from './digest.gaps';
import { upgradeDigest } from './digest.legacy';
import { enrichTrades } from './digest.trades';
import { applyContextBudget } from './digest.notes';
import { clamp, countWords } from './mentor.advice';
import { digestHash } from './mentor.mapper';
import { adviceJsonSchema, buildSystemPrompt } from './mentor.prompt';

const dec = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

/** Fila cruda mínima para ejercitar `enrichTrades`. */
function row(overrides: {
  id: string;
  enteredAt: string;
  exitedAt?: string;
  points: string;
  net?: string;
  source?: string;
  contracts?: number;
  direction?: string;
  prices?: Partial<Record<'entryPrice' | 'plannedStop' | 'plannedTarget' | 'mae' | 'mfe', string>>;
}): Parameters<typeof enrichTrades>[0][number] {
  const enteredAt = new Date(overrides.enteredAt);
  const price = (value?: string): Prisma.Decimal | null => (value ? dec(value) : null);
  return {
    id: overrides.id,
    enteredAt,
    exitedAt: new Date(overrides.exitedAt ?? overrides.enteredAt),
    durationSeconds: 120,
    contracts: overrides.contracts ?? 1,
    direction: overrides.direction ?? 'LONG',
    exitReason: 'TARGET',
    emotion: 'CONFIDENT',
    source: overrides.source ?? 'MANUAL',
    entryReason: 'setup',
    notes: null,
    gross: dec(overrides.net ?? overrides.points),
    commission: zero,
    net: dec(overrides.net ?? overrides.points),
    pointsTotal: dec(overrides.points),
    entryPrice: price(overrides.prices?.entryPrice),
    plannedStop: price(overrides.prices?.plannedStop),
    plannedTarget: price(overrides.prices?.plannedTarget),
    mae: price(overrides.prices?.mae),
    mfe: price(overrides.prices?.mfe),
    pointValueSnapshot: dec('2'),
    tradeTypeId: 'tt-1',
    tradeType: { name: 'Breakout' },
    instrumentId: 'in-1',
    instrument: { symbol: 'MNQ' },
  };
}

describe('digest.stats', () => {
  it('deja los scratch fuera del denominador del win rate', () => {
    expect(winRateOf(3, 1)).toBe(75);
    expect(winRateOf(0, 0)).toBe(0);
  });

  it('devuelve null en profit factor cuando hay ganancias y ninguna pérdida', () => {
    expect(profitFactorOf(dec('100'), zero)).toBeNull();
    expect(profitFactorOf(zero, zero)).toBe(0);
    expect(profitFactorOf(dec('150'), dec('-50'))).toBe(3);
  });

  it('agrupa por día UTC, no por hora local', () => {
    expect(dateKeyUtc(new Date('2026-03-01T00:30:00.000Z'))).toBe('2026-03-01');
    expect(dateKeyUtc(new Date('2026-02-28T23:30:00.000Z'))).toBe('2026-02-28');
  });
});

describe('confidenceOf', () => {
  it('escala por tamaño de muestra', () => {
    expect(confidenceOf(30, null)).toBe('HIGH');
    expect(confidenceOf(10, null)).toBe('MEDIUM');
    expect(confidenceOf(9, null)).toBe('LOW');
  });

  it('degrada un nivel si un solo trade explica más de la mitad del P&L absoluto', () => {
    expect(confidenceOf(40, 60)).toBe('MEDIUM');
    expect(confidenceOf(12, 80)).toBe('LOW');
    expect(confidenceOf(40, 50)).toBe('HIGH');
  });
});

describe('enrichTrades', () => {
  const trades = enrichTrades([
    row({
      id: 'a',
      enteredAt: '2026-03-02T13:00:00.000Z',
      exitedAt: '2026-03-02T13:02:00.000Z',
      points: '-5',
    }),
    row({
      id: 'b',
      enteredAt: '2026-03-02T13:05:00.000Z',
      exitedAt: '2026-03-02T13:06:00.000Z',
      points: '-4',
    }),
    row({ id: 'c', enteredAt: '2026-03-02T13:10:00.000Z', points: '8' }),
    row({ id: 'd', enteredAt: '2026-03-03T13:00:00.000Z', points: '3' }),
  ]);

  it('numera los trades dentro de cada día UTC', () => {
    expect(trades.map(trade => trade.ordinalOfDay)).toEqual([1, 2, 3, 1]);
  });

  it('clasifica el resultado previo sin acumular categorías', () => {
    expect(trades.map(trade => trade.priorOutcome)).toEqual([
      'FIRST_OF_DAY',
      'AFTER_ONE_LOSS',
      'AFTER_TWO_PLUS_LOSSES',
      'FIRST_OF_DAY',
    ]);
  });

  it('mide el hueco hasta la siguiente entrada sólo dentro del día', () => {
    expect(trades[0]?.secondsToNext).toBe(180);
    expect(trades[2]?.secondsToNext).toBeNull();
    expect(trades[3]?.secondsToNext).toBeNull();
  });
});

describe('buildDimensions', () => {
  const trades = enrichTrades([
    row({ id: 'a', enteredAt: '2026-03-02T13:00:00.000Z', points: '-5', contracts: 1 }),
    row({ id: 'b', enteredAt: '2026-03-02T14:00:00.000Z', points: '9', contracts: 7 }),
    row({ id: 'c', enteredAt: '2026-03-03T13:00:00.000Z', points: '2', source: 'NINJATRADER' }),
  ]);
  const dimensions = buildDimensions(trades);

  it('produce una partición en las 11 dimensiones', () => {
    expect(dimensions).toHaveLength(11);
    for (const dimension of dimensions) {
      const total = dimension.buckets.reduce((sum, bucket) => sum + bucket.trades, 0);
      expect(total).toBe(trades.length);
    }
  });

  it('manda los importados al bucket UNREVIEWED de emoción y salida', () => {
    const emotion = dimensions.find(dimension => dimension.id === 'EMOTION');
    const unreviewed = emotion?.buckets.find(bucket => bucket.key === mentorUnreviewedBucketKey);
    expect(unreviewed?.trades).toBe(1);
  });

  it('respeta las fronteras de los tramos de contratos', () => {
    const contracts = dimensions.find(dimension => dimension.id === 'CONTRACTS');
    expect(contracts?.buckets.map(bucket => bucket.key).sort()).toEqual(['1', '6-10']);
  });
});

describe('buildOverall', () => {
  const trades = enrichTrades([
    row({ id: 'a', enteredAt: '2026-03-02T13:00:00.000Z', points: '-5', net: '-100' }),
    row({ id: 'b', enteredAt: '2026-03-02T14:00:00.000Z', points: '9', net: '300' }),
  ]);

  it('separa el neto antes y después del fee de data', () => {
    const overall = buildOverall(trades, dec('50'));
    expect(overall.netBeforeDataFees).toBe('200.00');
    expect(overall.netAfterDataFees).toBe('150.00');
    expect(overall.dataFees).toBe('50.00');
  });

  it('no imputa el fee a los buckets', () => {
    const dimensions = buildDimensions(trades);
    const direction = dimensions.find(dimension => dimension.id === 'DIRECTION');
    const long = direction?.buckets.find(bucket => bucket.key === 'LONG');
    expect(long?.netBeforeDataFees).toBe('200.00');
  });
});

describe('buildEliminateCandidates', () => {
  it('sólo propone buckets perdedores con confianza suficiente', () => {
    const dimensions = [
      {
        id: 'EMOTION' as const,
        label: 'Emoción',
        actionable: true,
        buckets: [
          bucket('MISTAKE', '-400', 'HIGH'),
          bucket('CONFIDENT', '900', 'HIGH'),
          bucket('PARAM_ERROR', '-90', 'LOW'),
          bucket(mentorUnreviewedBucketKey, '-500', 'HIGH'),
        ],
      },
    ];
    const candidates = buildEliminateCandidates(dimensions, '500.00', 120);
    expect(candidates.map(candidate => candidate.bucketKey)).toEqual(['MISTAKE']);
    expect(candidates[0]?.netWithoutBucket).toBe('900.00');
    expect(candidates[0]?.delta).toBe('400.00');
  });

  it('descarta el bucket con la mayoría de los trades: eso sería dejar de operar', () => {
    const dimensions = [
      {
        id: 'INSTRUMENT' as const,
        label: 'Instrumento',
        actionable: true,
        buckets: [bucket('MNQ', '-400', 'HIGH')],
      },
    ];
    const bucketTrades = dimensions[0]?.buckets[0]?.trades ?? 0;
    const twice = bucketTrades * 2;
    expect(buildEliminateCandidates(dimensions, '-400.00', bucketTrades)).toHaveLength(0);
    expect(buildEliminateCandidates(dimensions, '-400.00', twice - 1)).toHaveLength(0);
    expect(buildEliminateCandidates(dimensions, '-400.00', twice)).toHaveLength(1);
  });

  it('no propone eliminar lo que sólo se conoce al cerrar el trade', () => {
    const dimensions = [
      {
        id: 'EXIT_REASON' as const,
        label: 'Motivo de salida',
        actionable: false,
        buckets: [bucket('INITIAL_STOP', '-3000', 'HIGH')],
      },
    ];
    expect(buildEliminateCandidates(dimensions, '500.00', 120)).toHaveLength(0);
  });

  it('pone la señal clara antes que un indicio de mayor impacto', () => {
    const dimensions = [
      {
        id: 'WEEKDAY' as const,
        label: 'Día',
        actionable: true,
        buckets: [
          bucket('3', '-900', 'HIGH'),
          { ...bucket('5', '-200', 'HIGH'), signal: 'CLEAR' as const },
        ],
      },
    ];
    const candidates = buildEliminateCandidates(dimensions, '500.00', 120);
    expect(candidates.map(candidate => candidate.bucketKey)).toEqual(['5', '3']);
  });
});

describe('señal de un bucket', () => {
  const day = (index: number): string =>
    `2026-03-${String(index + 1).padStart(2, '0')}T13:00:00.000Z`;
  const directionOf = (nets: string[]) =>
    buildDimensions(
      enrichTrades(
        nets.map((net, index) => row({ id: `t${index}`, enteredAt: day(index), points: net, net })),
      ),
    ).find(dimension => dimension.id === 'DIRECTION')?.buckets[0];

  it('es clara cuando el rango del neto medio excluye el cero', () => {
    const losing = directionOf(
      Array.from({ length: 12 }, (_, index) => (index % 2 ? '-50' : '-60')),
    );
    expect(losing?.signal).toBe('CLEAR');
    expect(Number(losing?.expectancyRange?.high)).toBeLessThan(0);
  });

  it('es un indicio cuando pierde pero el rango cruza el cero', () => {
    const noisy = directionOf(
      Array.from({ length: 12 }, (_, index) => (index % 2 ? '90' : '-100')),
    );
    expect(Number(noisy?.netBeforeDataFees)).toBeLessThan(0);
    expect(noisy?.signal).toBe('UNCLEAR');
  });

  it('nunca es clara sin muestra suficiente', () => {
    expect(directionOf(['-50', '-50', '-50'])?.signal).toBe('UNCLEAR');
    expect(directionOf(['-50'])?.expectancyRange).toBeNull();
  });
});

describe('ventana de evidencia', () => {
  it('suma los dos meses anteriores al mes elegido', () => {
    const previous = resolvePreviousRange({ month: '2026-11' });
    expect(previous?.gte.toISOString()).toBe('2026-09-01T00:00:00.000Z');
    expect(previous?.lt).toEqual(resolveRange({ month: '2026-11' })?.gte);
  });

  it('cruza el cambio de año y lo dice en la etiqueta', () => {
    const query = { month: '2027-01' };
    const previous = resolvePreviousRange(query);
    expect(previous?.gte.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(previous && evidenceLabel(previous, resolvePeriod(query, []))).toBe('Nov 2026–Ene 2027');
  });

  it('no amplía un año ni el histórico', () => {
    expect(resolvePreviousRange({ year: 2026 })).toBeNull();
    expect(resolvePreviousRange({})).toBeNull();
  });
});

describe('buildExecution', () => {
  const sample = 10;
  const pointsPerWin = '20';
  /** Hora distinta del mismo día para cada trade. */
  const hour = (index: number): string =>
    `2026-03-02T${String(index + 1).padStart(2, '0')}:00:00.000Z`;
  type RowOverrides = Partial<Parameters<typeof row>[0]>;
  const repeat = (count: number, overrides: RowOverrides) =>
    enrichTrades(
      Array.from({ length: count }, (_, index) =>
        row({ id: `t${index}`, enteredAt: hour(index), points: pointsPerWin, ...overrides }),
      ),
    );

  it('calcula R en long y en short con el stop del lado correcto', () => {
    const long = repeat(sample, { prices: { entryPrice: '100', plannedStop: '90' } });
    const short = repeat(sample, {
      direction: 'SHORT',
      prices: { entryPrice: '100', plannedStop: '110', plannedTarget: '70' },
    });
    expect(buildExecution(long).risk?.avgR).toBe(2);
    expect(buildExecution(long).risk?.avgRiskMoney).toBe('20.00');
    expect(buildExecution(short).risk?.avgR).toBe(2);
    expect(buildExecution(short).risk?.avgPlannedReward).toBe(3);
  });

  it('descarta un stop del lado equivocado en vez de invertir el signo', () => {
    const wrong = buildExecution(
      repeat(sample, { prices: { entryPrice: '100', plannedStop: '110' } }),
    );
    expect(wrong.coverage.withRisk).toBe(0);
    expect(wrong.risk).toBeNull();
  });

  it('no da métricas sin muestra y nunca convierte un nulo en cero', () => {
    const few = buildExecution(
      repeat(sample - 1, { prices: { entryPrice: '100', plannedStop: '90' } }),
    );
    expect(few.coverage.withRisk).toBe(sample - 1);
    expect(few.risk).toBeNull();
    expect(few.excursion).toBeNull();
  });

  it('cuenta los stops excedidos con margen por deslizamiento', () => {
    const prices = { entryPrice: '100', plannedStop: '90' };
    expect(buildExecution(repeat(sample, { points: '-10.5', prices })).risk?.stopsExceeded).toBe(0);
    expect(buildExecution(repeat(sample, { points: '-15', prices })).risk?.stopsExceeded).toBe(
      sample,
    );
  });

  it('mide lo que se quedó de un ganador y los perdedores que iban a favor', () => {
    const winners = repeat(sample, { prices: { mae: '5', mfe: '40' } });
    expect(buildExecution(winners).excursion?.winnersCapturePct).toBe(50);
    const losers = repeat(sample, { points: '-10', prices: { mae: '12', mfe: '15' } });
    expect(buildExecution(losers).excursion?.losersOnceGreen).toBe(sample);
  });

  it('mide el MFE sin exigir el MAE, y deja en null lo que falta', () => {
    const losers = buildExecution(repeat(sample, { points: '-10', prices: { mfe: '15' } }));
    expect(losers.excursion).toEqual({
      winnersCapturePct: null,
      avgMaeWinners: null,
      avgMaeLosers: null,
      losers: sample,
      losersOnceGreen: sample,
    });
    const winners = buildExecution(repeat(sample, { prices: { mfe: '40' } }));
    expect(winners.excursion?.winnersCapturePct).toBe(50);
  });

  it('mide el MAE sin exigir el MFE, y no cuenta cero perdedores', () => {
    const { excursion } = buildExecution(repeat(sample, { points: '-10', prices: { mae: '12' } }));
    expect(excursion).toEqual({
      winnersCapturePct: null,
      avgMaeWinners: null,
      avgMaeLosers: 12,
      losers: null,
      losersOnceGreen: null,
    });
  });

  it('exige la muestra mínima a cada dato por separado', () => {
    const both = repeat(sample - 1, { points: '-10', prices: { mae: '12', mfe: '15' } });
    const onlyMfe = repeat(1, { points: '-10', prices: { mfe: '15' } });
    const { coverage, excursion } = buildExecution([...both, ...onlyMfe]);
    expect(coverage).toMatchObject({ withMfe: sample, withMae: sample - 1 });
    expect(excursion).toMatchObject({ losersOnceGreen: sample, avgMaeLosers: null });
  });

  it('ignora un MFE menor que lo ganado: es un dato mal cargado', () => {
    const invalid = buildExecution(repeat(sample, { prices: { mae: '5', mfe: '10' } }));
    expect(invalid.coverage.withMfe).toBe(0);
    expect(invalid.excursion).toMatchObject({ winnersCapturePct: null, losers: null });
  });

  it('agrega sus dimensiones sólo cuando alguien registró el dato', () => {
    const ids = (trades: ReturnType<typeof repeat>) =>
      buildDimensions(trades).map(dimension => dimension.id);
    expect(ids(repeat(1, {}))).not.toContain('R_RESULT');
    const measured = repeat(1, { prices: { entryPrice: '100', plannedStop: '90' } });
    expect(ids(measured)).toContain('R_RESULT');
    expect(ids(measured)).not.toContain('MFE_CAPTURE');
  });
});

describe('seguimiento de reglas', () => {
  const enoughTrades = 10;
  const fewTrades = 4;

  it('mide una regla de evitar por cuánto cae el peso del grupo', () => {
    expect(followUpStatus('AVOID', 40, 20, enoughTrades)).toBe('KEPT');
    expect(followUpStatus('AVOID', 40, 0, enoughTrades)).toBe('KEPT');
    expect(followUpStatus('AVOID', 40, 30, enoughTrades)).toBe('PARTIAL');
    expect(followUpStatus('AVOID', 40, 40, enoughTrades)).toBe('BROKEN');
  });

  it('da por cumplida una prioridad que no baja o que ya es casi todo', () => {
    expect(followUpStatus('PREFER', 60, 75, enoughTrades)).toBe('KEPT');
    expect(followUpStatus('PREFER', 98, 92, enoughTrades)).toBe('KEPT');
    expect(followUpStatus('PREFER', 60, 40, enoughTrades)).toBe('BROKEN');
  });

  it('deja a medias una prioridad que baja poco, en vez de darla por incumplida', () => {
    expect(followUpStatus('PREFER', 60, 59.5, enoughTrades)).toBe('PARTIAL');
    expect(followUpStatus('PREFER', 60, 48, enoughTrades)).toBe('PARTIAL');
    expect(followUpStatus('PREFER', 60, 47, enoughTrades)).toBe('BROKEN');
  });

  it('no da veredicto sin muestra ni sin una intención medible', () => {
    expect(followUpStatus('AVOID', 40, 0, fewTrades)).toBe('UNKNOWN');
    expect(followUpStatus('OTHER', 40, 0, enoughTrades)).toBe('UNKNOWN');
  });

  /** 2026-03-02 es lunes: cada índice cae en un día distinto de la misma semana. */
  const weekday = (index: number): string =>
    `2026-03-${String(index + 2).padStart(2, '0')}T13:00:00.000Z`;
  const monday = { dimensionId: 'WEEKDAY' as const, bucketKey: '1' };
  const previousTrades = enrichTrades([
    row({ id: 'a', enteredAt: weekday(0), points: '-5', net: '-50' }),
    row({ id: 'b', enteredAt: weekday(1), points: '5', net: '50' }),
  ]);
  const report = (rule: object) => ({
    id: 'r-1',
    periodLabel: 'Febrero 2026',
    digest: { ...digestFixture(), dimensions: buildDimensions(previousTrades) },
    advice: { diagnosis: { text: 'd' }, rules: [rule], focus: { text: 'f' } },
  });
  const current = enrichTrades(
    Array.from({ length: 5 }, (_, index) =>
      row({ id: `n${index}`, enteredAt: weekday(1), points: '3', net: '30' }),
    ),
  );

  it('compara el grupo citado antes y ahora; si desaparece cuenta cero trades', () => {
    const rule = { text: 'No operes los lunes.', refs: [monday], intent: 'AVOID' };
    const [item] = buildFollowUp(report(rule), current);
    expect(item).toMatchObject({
      label: 'Lunes',
      status: 'KEPT',
      before: { trades: 1, tradesPct: 50, netBeforeDataFees: '-50.00' },
      after: { trades: 0, tradesPct: 0, netBeforeDataFees: '0.00' },
    });
  });

  it('sin el dato en el periodo no muestra una caída a cero', () => {
    const measured = enrichTrades([
      row({ id: 'm', enteredAt: weekday(0), points: '5', prices: { mfe: '20' } }),
    ]);
    const ref = { dimensionId: 'MFE_CAPTURE' as const, bucketKey: 'LT_50' };
    const rule = { text: 'Deja correr el trade.', refs: [ref], intent: 'OTHER' };
    const previous = report(rule);
    const digest = { ...previous.digest, dimensions: buildDimensions(measured) };
    const [item] = buildFollowUp({ ...previous, digest }, current);
    expect(item?.before.trades).toBe(measured.length);
    expect(item).toMatchObject({ after: null, status: 'UNKNOWN' });
  });

  it('acepta un informe viejo sin intención y lo deja sin veredicto', () => {
    const [item] = buildFollowUp(report({ text: 'No operes los lunes.', refs: [monday] }), current);
    expect(item?.status).toBe('UNKNOWN');
  });

  it('omite las reglas sin grupo y funciona sin informe anterior', () => {
    expect(buildFollowUp(report({ text: 'Respira.', refs: [] }), current)).toEqual([]);
    expect(buildFollowUp(null, current)).toEqual([]);
    expect(toPreviousAdvice(null)).toBeNull();
  });
});

describe('buildDataGaps', () => {
  it('dice cuántos trades tienen stop en lugar de negar el dato', () => {
    const trades = enrichTrades([
      row({
        id: 'a',
        enteredAt: '2026-03-02T13:00:00.000Z',
        points: '4',
        prices: { entryPrice: '100', plannedStop: '90' },
      }),
      row({ id: 'b', enteredAt: '2026-03-02T14:00:00.000Z', points: '4' }),
    ]);
    const gaps = buildDataGaps(buildExecution(trades), []).join(' ');
    expect(gaps).toContain('Sólo 1 de 2 trades tienen entrada y stop planeado');
    expect(gaps).not.toContain('UTC');
  });

  it('avisa sólo del recorrido que falta', () => {
    const covered = {
      trades: 50,
      withRisk: 0,
      withTarget: 0,
      withMae: 0,
      withMfe: 50,
    };
    const gaps = buildDataGaps({ coverage: covered, risk: null, excursion: null }, []).join(' ');
    expect(gaps).toContain('Sólo 0 de 50 trades tienen MAE');
    expect(gaps).not.toContain('trades tienen MFE');
  });
});

describe('digestHash', () => {
  it('ignora la hora de cálculo y cambia con el modelo', () => {
    const digest = digestFixture();
    const later = { ...digest, generatedAt: '2027-01-01T00:00:00.000Z' };
    expect(digestHash(later, 'modelo-a')).toBe(digestHash(digest, 'modelo-a'));
    expect(digestHash(digest, 'modelo-b')).not.toBe(digestHash(digest, 'modelo-a'));
  });
});

describe('upgradeDigest', () => {
  it('abre un informe de la versión 1 sin inventar señal', () => {
    const { evidence: _evidence, ...legacy } = { ...digestFixture(), digestVersion: 1 };
    const upgraded = upgradeDigest(legacy);
    expect(upgraded.evidence.trades).toBe(legacy.overall.trades);
    expect(upgraded.dimensions[0]?.buckets[0]?.signal).toBeNull();
  });
});

describe('buildBehavior', () => {
  it('mide la disciplina sólo sobre los trades cargados a mano', () => {
    const trades = enrichTrades([
      row({ id: 'a', enteredAt: '2026-03-02T13:00:00.000Z', points: '4' }),
      row({ id: 'b', enteredAt: '2026-03-02T14:00:00.000Z', points: '4', source: 'NINJATRADER' }),
    ]);
    const behavior = buildBehavior(trades);
    expect(behavior.discipline.targetExitPct).toBe(100);
    expect(behavior.discipline.reviewedPct).toBe(50);
  });
});

describe('resolvePeriod', () => {
  it('recorta «todo» al último trade y no a now()', () => {
    const trades = enrichTrades([
      row({ id: 'a', enteredAt: '2026-01-05T13:00:00.000Z', points: '1' }),
      row({ id: 'b', enteredAt: '2026-02-09T13:00:00.000Z', points: '1' }),
    ]);
    const period = resolvePeriod({}, trades);
    expect(period.from).toBe('2026-01-05T13:00:00.000Z');
    expect(period.to).toBe('2026-02-09T13:00:00.000Z');
  });

  it('usa el mes completo en UTC', () => {
    const period = resolvePeriod({ month: '2026-02' }, []);
    expect(period.from).toBe('2026-02-01T00:00:00.000Z');
    expect(period.to).toBe('2026-02-28T23:59:59.999Z');
    expect(period.label).toBe('Febrero 2026');
  });
});

describe('applyContextBudget', () => {
  it('recorta la serie diaria antes que el texto libre', () => {
    const digest = digestFixture();
    const budget = JSON.stringify(digest).length - 2000;
    const trimmed = applyContextBudget(digest, budget);
    expect(trimmed.daily.length).toBeLessThan(digest.daily.length);
    expect(trimmed.truncation.daily).toBe(true);
    expect(trimmed.notes.truncated).toBe(false);
  });
});

describe('normalización del consejo', () => {
  it('recorta en el último espacio y cuenta la elipsis dentro del límite', () => {
    const trimmed = clamp('palabra larguisima que no cabe entera', 20);
    expect(trimmed.length).toBeLessThanOrEqual(20);
    expect(trimmed.endsWith('…')).toBe(true);
    expect(trimmed).not.toContain('larguisim…');
  });

  it('cuenta palabras de forma determinista', () => {
    expect(countWords('  dos   palabras  ')).toBe(2);
    expect(countWords('')).toBe(0);
  });
});

describe('buildSystemPrompt', () => {
  it('pide menos caracteres que el tope para que ninguna frase llegue cortada', () => {
    const asked = Number(/leaks: máximo \d+, (\d+) caracteres/.exec(buildSystemPrompt())?.[1]);
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(mentorAdviceLimits.leakChars);
  });

  it('compara el mes con los anteriores por tasas, no por totales de distinta duración', () => {
    const line = buildSystemPrompt()
      .split('\n')
      .find(text => text.includes('"evidence.previous" no es null'));
    expect(line).toContain('"expectancy"');
    expect(line).toContain('Nunca compares sus totales');
  });
});

describe('adviceJsonSchema', () => {
  it('cierra los objetos y exige todas las claves, como pide Structured Outputs', () => {
    const schema = adviceJsonSchema();
    expect(schema['$schema']).toBeUndefined();
    expect(schema['additionalProperties']).toBe(false);
    expect(schema['required']).toEqual(['diagnosis', 'leaks', 'eliminate', 'rules', 'focus']);
    expect(JSON.stringify(schema)).not.toContain('maxLength');
  });
});

function bucket(
  key: string,
  net: string,
  confidence: 'HIGH' | 'MEDIUM' | 'LOW',
): Parameters<typeof buildEliminateCandidates>[0][number]['buckets'][number] {
  return {
    key,
    label: key,
    trades: 30,
    wins: 10,
    losses: 20,
    breakEven: 0,
    netBeforeDataFees: net,
    winRate: 33,
    avgWin: '0.00',
    avgLoss: '0.00',
    expectancy: '0.00',
    profitFactor: 1,
    sharePct: 50,
    topTradeConcentrationPct: 10,
    expectancyRange: null,
    signal: 'UNCLEAR',
    confidence,
  };
}

/** Digest sintético con serie diaria larga, para ejercitar la degradación. */
function digestFixture(): Parameters<typeof applyContextBudget>[0] {
  const trades = enrichTrades([
    row({ id: 'a', enteredAt: '2026-03-02T13:00:00.000Z', points: '4' }),
  ]);
  const dimensions = buildDimensions(trades);
  const overall = buildOverall(trades, zero);
  return {
    digestVersion: 2,
    generatedAt: '2026-03-03T00:00:00.000Z',
    period: resolvePeriod({}, trades),
    accountIds: ['acc-1'],
    accountSetKey: 'acc-1',
    accountLabel: 'Principal',
    currency: 'USD',
    mixedCurrencies: false,
    evidence: {
      label: 'Todo el histórico',
      from: '2026-03-02T13:00:00.000Z',
      to: '2026-03-02T13:00:00.000Z',
      trades: overall.trades,
      netBeforeDataFees: overall.netBeforeDataFees,
      previous: null,
    },
    overall,
    dimensions,
    behavior: buildBehavior(trades),
    execution: null,
    eliminateCandidates: [],
    daily: Array.from({ length: 400 }, (_, index) => ({
      date: `2025-01-${String((index % 28) + 1).padStart(2, '0')}`,
      trades: 3,
      net: '10.00',
      winRate: 50,
    })),
    monthly: [],
    notes: { trades: [], sessions: [], truncated: false },
    sourceMix: { manual: 1, imported: 0, importedPct: 0 },
    previousAdvice: null,
    followUp: [],
    dataGaps: [],
    truncation: { daily: false, monthly: false, notes: false },
  };
}

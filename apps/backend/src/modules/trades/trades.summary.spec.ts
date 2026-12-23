import { describe, expect, it } from 'vitest';
import { Prisma } from '../../prisma/client';
import { summarizeTrades, type TradeSummaryRow } from './trades.summary';

/** Fila mínima del resumen a partir de valores legibles. */
function row(enteredAt: string, points: string, net: string): TradeSummaryRow {
  return {
    enteredAt: new Date(enteredAt),
    pointsTotal: new Prisma.Decimal(points),
    net: new Prisma.Decimal(net),
  };
}

describe('summarizeTrades', () => {
  it('devuelve un resumen vacío sin trades', () => {
    expect(summarizeTrades([])).toEqual({
      trades: 0,
      winners: 0,
      losers: 0,
      breakEven: 0,
      netTotal: '0.00',
      winnersNet: '0.00',
      losersNet: '0.00',
      bestNet: '0.00',
      worstNet: '0.00',
      activeDays: 0,
      firstEnteredAt: null,
      lastEnteredAt: null,
      equityCurve: ['0.00'],
    });
  });

  it('clasifica ganadores, perdedores y break-even sin depender del orden', () => {
    const rows = [
      row('2026-03-04T15:00:00.000Z', '-20', '-200'),
      row('2026-03-02T14:00:00.000Z', '10', '100.50'),
      row('2026-03-03T14:00:00.000Z', '0.5', '-4.20'),
      row('2026-03-04T14:00:00.000Z', '-1', '-10'),
      row('2026-03-02T15:00:00.000Z', '-8', '-80.25'),
      row('2026-03-03T16:00:00.000Z', '25', '250'),
    ];

    expect(summarizeTrades(rows)).toEqual({
      trades: 6,
      winners: 2,
      losers: 2,
      breakEven: 2,
      netTotal: '56.05',
      winnersNet: '350.50',
      losersNet: '-280.25',
      bestNet: '250.00',
      worstNet: '-200.00',
      activeDays: 3,
      firstEnteredAt: '2026-03-02T14:00:00.000Z',
      lastEnteredAt: '2026-03-04T15:00:00.000Z',
      equityCurve: ['0.00', '20.25', '266.05', '56.05'],
    });
  });

  it('mantiene el peor en cero cuando solo hay ganadores', () => {
    const summary = summarizeTrades([
      row('2026-03-02T14:00:00.000Z', '4', '40'),
      row('2026-03-02T15:00:00.000Z', '9', '90'),
    ]);

    expect(summary.bestNet).toBe('90.00');
    expect(summary.worstNet).toBe('0.00');
  });

  it('mantiene el mejor en cero cuando solo hay perdedores', () => {
    const summary = summarizeTrades([
      row('2026-03-02T14:00:00.000Z', '-4', '-40'),
      row('2026-03-02T15:00:00.000Z', '-9', '-90'),
    ]);

    expect(summary.bestNet).toBe('0.00');
    expect(summary.worstNet).toBe('-90.00');
  });

  it('suma importes sin error de punto flotante', () => {
    const summary = summarizeTrades([
      row('2026-03-02T14:00:00.000Z', '2', '0.1'),
      row('2026-03-02T15:00:00.000Z', '2', '0.2'),
    ]);

    expect(summary.netTotal).toBe('0.30');
    expect(summary.winnersNet).toBe('0.30');
  });

  it('separa los días por medianoche UTC', () => {
    const summary = summarizeTrades([
      row('2026-03-05T23:59:59.000Z', '3', '30'),
      row('2026-03-06T00:00:00.000Z', '-3', '-10'),
    ]);

    expect(summary.activeDays).toBe(2);
    expect(summary.equityCurve).toEqual(['0.00', '30.00', '20.00']);
  });
});

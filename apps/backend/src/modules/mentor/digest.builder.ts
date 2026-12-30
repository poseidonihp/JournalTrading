import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../prisma/client';
import type {
  MentorDigest,
  MentorEvidence,
  MentorPeriod,
  MentorPeriodQuery,
} from '@journal/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  buildBehavior,
  buildDaily,
  buildEliminateCandidates,
  buildMonthly,
  buildOverall,
  buildSourceMix,
} from './digest.behavior';
import { buildDimensions } from './digest.dimensions';
import { buildExecution } from './digest.execution';
import { buildFollowUp, toPreviousAdvice, type IPreviousReport } from './digest.followup';
import { buildDataGaps } from './digest.gaps';
import { applyContextBudget, collectNotes, type ISessionRow } from './digest.notes';
import {
  evidenceLabel,
  resolvePeriod,
  resolvePreviousRange,
  resolveRange,
  type IDateRange,
} from './digest.period';
import { enrichTrades } from './digest.trades';
import { zero, type IDigestTrade } from './digest.stats';

/** Versión del digest. Subirla invalida el cache y permite añadir bloques nuevos. */
export const digestVersion = 3;

/** Clave del alcance cuando el informe cubre todas las cuentas del usuario. */
export const allAccountsKey = 'ALL';

/** Alcance de cuentas ya resuelto y validado como propiedad del usuario. */
export interface IAccountScope {
  ids: string[];
  key: string;
  label: string;
  currency: string;
  mixedCurrencies: boolean;
}

/**
 * Arma el digest determinista: carga los datos crudos con Prisma y ensambla
 * todos los números. No depende de OpenAI y funciona sin API key.
 * @class
 */
@Injectable()
export class DigestBuilder {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Construye el digest completo del periodo y el alcance pedidos.
   * @param {string} userId - Dueño de los datos
   * @param {MentorPeriodQuery} query - Cuenta y periodo
   * @param {number} maxChars - Presupuesto de contexto en caracteres
   * @returns {Promise<MentorDigest>}
   */
  async build(userId: string, query: MentorPeriodQuery, maxChars: number): Promise<MentorDigest> {
    const scope = await this._resolveScope(userId, query.accountId);
    const range = resolveRange(query);
    const previousRange = resolvePreviousRange(query);
    const evidenceRange = range && previousRange ? { gte: previousRange.gte, lt: range.lt } : range;
    const evidenceTrades = await this._loadTrades(userId, scope.ids, evidenceRange);
    const trades = evidenceTrades.filter(trade => !range || trade.enteredAt >= range.gte);
    const period = resolvePeriod(query, trades);
    const [fees, sessions, previousReport, evidence] = await Promise.all([
      this._loadFees(scope.ids, range),
      this._loadSessions(userId, evidenceRange),
      this._loadPreviousReport(userId, scope.key, period),
      this._buildEvidence(scope.ids, evidenceTrades, period, previousRange),
    ]);

    const dimensions = buildDimensions(evidenceTrades);
    const overall = buildOverall(trades, fees);
    const execution = buildExecution(evidenceTrades);
    const digest: MentorDigest = {
      digestVersion,
      generatedAt: new Date().toISOString(),
      period,
      accountIds: scope.ids,
      accountSetKey: scope.key,
      accountLabel: scope.label,
      currency: scope.currency,
      mixedCurrencies: scope.mixedCurrencies,
      overall,
      evidence,
      dimensions,
      behavior: buildBehavior(evidenceTrades),
      execution,
      eliminateCandidates: buildEliminateCandidates(
        dimensions,
        evidence.netBeforeDataFees,
        evidence.trades,
      ),
      daily: buildDaily(evidenceTrades),
      monthly: buildMonthly(evidenceTrades),
      notes: collectNotes(evidenceTrades, sessions),
      sourceMix: buildSourceMix(evidenceTrades),
      previousAdvice: toPreviousAdvice(previousReport),
      followUp: buildFollowUp(previousReport, trades),
      dataGaps: buildDataGaps(execution, sessions),
      truncation: { daily: false, monthly: false, notes: false },
    };
    return applyContextBudget(digest, maxChars);
  }

  /**
   * Resuelve y valida el alcance de cuentas. Sin `accountId` son todas las del
   * usuario; con él, se comprueba que le pertenezca.
   * @private
   * @param {string} userId - Dueño de las cuentas
   * @param {string} [accountId] - Cuenta pedida
   * @returns {Promise<IAccountScope>}
   */
  private async _resolveScope(userId: string, accountId?: string): Promise<IAccountScope> {
    const accounts = await this.prisma.account.findMany({
      where: { userId, ...(accountId ? { id: accountId } : {}) },
      select: { id: true, name: true, currency: true },
      orderBy: { name: 'asc' },
    });
    if (accountId && accounts.length === 0) {
      throw new NotFoundException('La cuenta no existe o no te pertenece');
    }

    const currencies = new Set(accounts.map(account => account.currency));
    const single = accounts.length === 1 ? accounts[0] : undefined;
    return {
      ids: accounts.map(account => account.id),
      key: accountId ?? allAccountsKey,
      label: single ? single.name : `Todas las cuentas · ${accounts.length}`,
      currency: currencies.size === 1 ? (accounts[0]?.currency ?? 'USD') : 'MIXED',
      mixedCurrencies: currencies.size > 1,
    };
  }

  /**
   * Resume la ventana de evidencia y los KPIs de los meses previos al periodo.
   * @private
   * @param {string[]} accountIds - Cuentas del alcance
   * @param {IDigestTrade[]} trades - Trades de toda la ventana
   * @param {MentorPeriod} period - Periodo elegido
   * @param {IDateRange | null} previousRange - Meses previos, o null si no aplican
   * @returns {Promise<MentorEvidence>}
   */
  private async _buildEvidence(
    accountIds: string[],
    trades: IDigestTrade[],
    period: MentorPeriod,
    previousRange: IDateRange | null,
  ): Promise<MentorEvidence> {
    const { netBeforeDataFees } = buildOverall(trades, zero);
    if (!previousRange) {
      const { label, from, to } = period;
      return { trades: trades.length, previous: null, label, from, to, netBeforeDataFees };
    }
    const previousTrades = trades.filter(trade => trade.enteredAt < previousRange.lt);
    const previousFees = await this._loadFees(accountIds, previousRange);
    return {
      label: evidenceLabel(previousRange, period),
      from: previousRange.gte.toISOString(),
      to: period.to,
      trades: trades.length,
      previous: previousTrades.length === 0 ? null : buildOverall(previousTrades, previousFees),
      netBeforeDataFees,
    };
  }

  /**
   * Carga los trades del rango y los enriquece con el orden dentro del día, el
   * resultado previo y el hueco hasta la siguiente entrada.
   * @private
   * @param {string} userId - Dueño de los trades
   * @param {string[]} accountIds - Cuentas del alcance
   * @param {IDateRange | undefined} range - Rango de `enteredAt`
   * @returns {Promise<IDigestTrade[]>}
   */
  private async _loadTrades(
    userId: string,
    accountIds: string[],
    range: IDateRange | undefined,
  ): Promise<IDigestTrade[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.trade.findMany({
      where: { userId, accountId: { in: accountIds }, ...(range ? { enteredAt: range } : {}) },
      select: {
        id: true,
        enteredAt: true,
        exitedAt: true,
        durationSeconds: true,
        contracts: true,
        direction: true,
        exitReason: true,
        emotion: true,
        source: true,
        entryReason: true,
        notes: true,
        gross: true,
        commission: true,
        net: true,
        pointsTotal: true,
        entryPrice: true,
        plannedStop: true,
        plannedTarget: true,
        mae: true,
        mfe: true,
        pointValueSnapshot: true,
        tradeTypeId: true,
        tradeType: { select: { name: true } },
        instrumentId: true,
        instrument: { select: { symbol: true } },
      },
      orderBy: [{ enteredAt: 'asc' }, { id: 'asc' }],
    });
    return enrichTrades(rows);
  }

  /**
   * Fee de data del rango. Se filtra por el mismo rango que los trades y no por
   * el periodo recortado, o el total no cuadraría con el del dashboard.
   * @private
   * @param {string[]} accountIds - Cuentas del alcance
   * @param {IDateRange | undefined} range - Rango de `periodStart`
   * @returns {Promise<Prisma.Decimal>}
   */
  private async _loadFees(
    accountIds: string[],
    range: IDateRange | undefined,
  ): Promise<Prisma.Decimal> {
    if (accountIds.length === 0) {
      return zero;
    }
    const charges = await this.prisma.dataFeeCharge.findMany({
      where: { accountId: { in: accountIds }, ...(range ? { periodStart: range } : {}) },
      select: { amount: true },
    });
    return charges.reduce((total, charge) => total.plus(charge.amount), zero);
  }

  private async _loadSessions(
    userId: string,
    range: IDateRange | undefined,
  ): Promise<ISessionRow[]> {
    return this.prisma.session.findMany({
      where: { userId, ...(range ? { date: range } : {}) },
      select: { date: true, notes: true, mood: true },
      orderBy: { date: 'asc' },
    });
  }

  /**
   * Último informe de un periodo **estrictamente anterior**. Si fuera «el más
   * reciente», regenerar el mes en curso cambiaría el hash y el cache nunca acertaría.
   * @private
   * @param {string} userId - Dueño de los informes
   * @param {string} accountSetKey - Alcance de cuentas
   * @param {MentorPeriod} period - Periodo en curso
   * @returns {Promise<IPreviousReport | null>}
   */
  private async _loadPreviousReport(
    userId: string,
    accountSetKey: string,
    period: MentorPeriod,
  ): Promise<IPreviousReport | null> {
    return this.prisma.mentorReport.findFirst({
      where: {
        userId,
        accountSetKey,
        status: 'OK',
        periodTo: { lt: new Date(period.from) },
      },
      select: { id: true, periodLabel: true, advice: true, digest: true },
      orderBy: [{ periodTo: 'desc' }, { createdAt: 'desc' }],
    });
  }
}

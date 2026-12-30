import type { UpdateTradeDto } from '@journal/shared-types';
import {
  Prisma,
  type Instrument as PrismaInstrument,
  type Trade as PrismaTrade,
} from '../../prisma/client';

/** Importes de un trade tal como se guardan. */
export interface ITradeMoney {
  pointValue: Prisma.Decimal;
  gross: Prisma.Decimal;
  commission: Prisma.Decimal;
  net: Prisma.Decimal;
}

/** Decimales con los que se guardan bruto, comisión y neto. */
const moneyDecimals = 2;

/** Diferencia máxima que dejó el redondeo en trades ya guardados. */
const roundingGap = new Prisma.Decimal('0.01');

type StoredTradeMoney = Pick<
  PrismaTrade,
  | 'instrumentId'
  | 'contracts'
  | 'pointsTotal'
  | 'pointValueSnapshot'
  | 'gross'
  | 'commission'
  | 'net'
>;

/**
 * Redondea un importe a centavos, igual que la columna que lo guarda.
 * Hay que hacerlo antes de restar, o el neto no cuadra con bruto y comisión.
 * @param {Prisma.Decimal} amount - Importe sin redondear
 * @returns {Prisma.Decimal}
 */
export function toCents(amount: Prisma.Decimal): Prisma.Decimal {
  return amount.toDecimalPlaces(moneyDecimals);
}

/**
 * Importes de un trade editado; solo recalcula lo que cambió en la edición.
 * Con el mismo instrumento usa el valor por punto guardado, no el del catálogo.
 * Un neto guardado con un centavo de redondeo se conserva si nada más cambió.
 * @param {StoredTradeMoney} current - Trade guardado
 * @param {UpdateTradeDto} dto - Cambios; `netOverride: null` pide recalcular el neto
 * @param {Pick<PrismaInstrument, 'id' | 'pointValue'>} instrument - Instrumento resultante
 * @returns {ITradeMoney}
 */
export function resolveTradeMoney(
  current: StoredTradeMoney,
  dto: UpdateTradeDto,
  instrument: Pick<PrismaInstrument, 'id' | 'pointValue'>,
): ITradeMoney {
  const sameInstrument = instrument.id === current.instrumentId;
  const pointValue = sameInstrument ? current.pointValueSnapshot : instrument.pointValue;
  const points = new Prisma.Decimal(dto.pointsTotal ?? current.pointsTotal);
  const contracts = dto.contracts ?? current.contracts;
  const commission = toCents(new Prisma.Decimal(dto.commission ?? current.commission));

  const samePosition =
    sameInstrument && contracts === current.contracts && points.eq(current.pointsTotal);
  const calculatedGross = samePosition ? current.gross : points.mul(pointValue).mul(contracts);
  const gross = toCents(
    dto.grossOverride ? new Prisma.Decimal(dto.grossOverride) : calculatedGross,
  );

  const sameAmounts = gross.eq(current.gross) && commission.eq(current.commission);
  const recalculated = gross.minus(commission);
  const isRounding = current.net.minus(recalculated).abs().lte(roundingGap);
  const keepsNet = sameAmounts && (dto.netOverride === undefined || isRounding);
  const calculatedNet = keepsNet ? current.net : recalculated;
  const net = dto.netOverride ? new Prisma.Decimal(dto.netOverride) : calculatedNet;

  return { pointValue, gross, commission, net };
}

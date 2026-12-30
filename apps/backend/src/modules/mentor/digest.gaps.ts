import { mentorMinimumSample, type MentorExecution } from '@journal/shared-types';
import type { ISessionRow } from './digest.notes';

/**
 * Lo que falta en estos datos, según la cobertura real y no una lista fija.
 * @param {MentorExecution} execution - Métricas de ejecución y su cobertura
 * @param {readonly ISessionRow[]} sessions - Notas del notebook de la evidencia
 * @returns {string[]}
 */
export function buildDataGaps(
  { coverage, risk }: MentorExecution,
  sessions: readonly ISessionRow[],
): string[] {
  const gaps = [
    'Las horas y los días son los que registró el trader en su reloj; no se conoce su zona horaria.',
  ];
  if (!risk) {
    gaps.push(
      `Sólo ${coverage.withRisk} de ${coverage.trades} trades tienen entrada y stop planeado: no concluyas sobre R, riesgo por trade ni calidad del stop.`,
    );
  }
  if (coverage.withMfe < mentorMinimumSample) {
    gaps.push(
      `Sólo ${coverage.withMfe} de ${coverage.trades} trades tienen MFE: no concluyas cuánto se devolvió ni si se salió antes de tiempo.`,
    );
  }
  if (coverage.withMae < mentorMinimumSample) {
    gaps.push(
      `Sólo ${coverage.withMae} de ${coverage.trades} trades tienen MAE: no concluyas cuánto recorrido en contra se aguantó.`,
    );
  }
  if (!sessions.some(session => session.notes.trim())) {
    gaps.push('No hay notas del notebook: no se conoce el estado de ánimo ni el plan del día.');
  }
  return gaps;
}

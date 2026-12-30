import { describe, expect, it } from 'vitest';
import { mentorAdviceLimits, type MentorAdvice, type MentorDigest } from '@journal/shared-types';
import { normalizeAdvice, totalWords, trimToWordBudget } from './mentor.advice';

/** Digest mínimo con los buckets que las referencias deben poder resolver. */
const digest = {
  dimensions: [
    {
      id: 'DIRECTION',
      label: 'Dirección',
      actionable: true,
      buckets: [
        { key: 'LONG', confidence: 'HIGH' },
        { key: 'SHORT', confidence: 'HIGH' },
      ],
    },
    {
      id: 'EMOTION',
      label: 'Emoción',
      actionable: true,
      buckets: [
        { key: 'MISTAKE', confidence: 'MEDIUM' },
        { key: 'PARAM_ERROR', confidence: 'LOW' },
      ],
    },
    {
      id: 'DURATION',
      label: 'Duración',
      actionable: false,
      buckets: [{ key: 'M5_15', confidence: 'HIGH' }],
    },
  ],
  eliminateCandidates: [{ dimensionId: 'DIRECTION', bucketKey: 'SHORT' }],
} as unknown as MentorDigest;

/** Consejo válido al que se le puede cambiar un campo por prueba. */
function advice(overrides: Partial<MentorAdvice> = {}): MentorAdvice {
  return {
    diagnosis: {
      text: 'Pierdes en short.',
      refs: [{ dimensionId: 'DIRECTION', bucketKey: 'SHORT' }],
    },
    leaks: [{ dimensionId: 'EMOTION', bucketKey: 'MISTAKE', text: 'Entras sin plan.' }],
    eliminate: [
      { dimensionId: 'DIRECTION', bucketKey: 'SHORT', text: 'Habrías cerrado en verde.' },
    ],
    rules: [{ text: 'Sólo long antes de las 15h.', refs: [], intent: 'OTHER' }],
    focus: { text: 'Una operación por señal.', refs: [] },
    ...overrides,
  };
}

describe('trimToWordBudget', () => {
  it('recorta cuando las palabras son muy cortas aunque quepan en caracteres', () => {
    const many = Array.from({ length: 120 }, () => 'a').join(' ');
    const draft = advice({
      focus: { text: many, refs: [] },
      rules: [{ text: many, refs: [], intent: 'OTHER' }],
    });
    expect(totalWords(draft)).toBeGreaterThan(mentorAdviceLimits.maxWords);

    const trimmed = trimToWordBudget(draft, mentorAdviceLimits.maxWords);
    expect(totalWords(trimmed)).toBeLessThanOrEqual(mentorAdviceLimits.maxWords);
  });

  it('empieza por el foco y deja el diagnóstico intacto', () => {
    const diagnosis = 'Uno dos tres cuatro cinco seis siete ocho nueve diez';
    const draft = advice({
      diagnosis: { text: diagnosis, refs: [] },
      focus: { text: Array.from({ length: 100 }, () => 'x').join(' '), refs: [] },
    });
    const trimmed = trimToWordBudget(draft, 40);
    expect(trimmed.diagnosis.text).toBe(diagnosis);
    expect(totalWords(trimmed)).toBeLessThanOrEqual(40);
  });

  it('nunca deja un campo vacío', () => {
    const draft = advice({ focus: { text: 'uno dos tres', refs: [] } });
    const trimmed = trimToWordBudget(draft, 1);
    expect(trimmed.focus.text.length).toBeGreaterThan(0);
    expect(trimmed.diagnosis.text.length).toBeGreaterThan(0);
  });
});

describe('normalizeAdvice', () => {
  it('aplica los máximos de array después del parseo', () => {
    const raw = JSON.stringify({
      ...advice(),
      leaks: Array.from({ length: 5 }, () => ({
        dimensionId: 'EMOTION',
        bucketKey: 'MISTAKE',
        text: 'fuga',
      })),
      rules: Array.from({ length: 5 }, () => ({ text: 'regla', refs: [], intent: 'OTHER' })),
      eliminate: Array.from({ length: 4 }, () => ({
        dimensionId: 'DIRECTION',
        bucketKey: 'SHORT',
        text: 'quitar',
      })),
    });
    const result = normalizeAdvice(raw, digest);
    expect(result.leaks).toHaveLength(mentorAdviceLimits.maxLeaks);
    expect(result.rules).toHaveLength(mentorAdviceLimits.maxRules);
    expect(result.eliminate).toHaveLength(mentorAdviceLimits.maxEliminate);
  });

  it('descarta referencias y hallazgos que no existen en el digest', () => {
    const raw = JSON.stringify({
      ...advice(),
      diagnosis: {
        text: 'Algo',
        refs: [
          { dimensionId: 'DIRECTION', bucketKey: 'LONG' },
          { dimensionId: 'HOUR', bucketKey: '99' },
        ],
      },
      leaks: [{ dimensionId: 'EMOTION', bucketKey: 'INVENTADO', text: 'fuga falsa' }],
    });
    const result = normalizeAdvice(raw, digest);
    expect(result.diagnosis.refs).toEqual([{ dimensionId: 'DIRECTION', bucketKey: 'LONG' }]);
    expect(result.leaks).toHaveLength(0);
  });

  it('sólo acepta eliminar un candidato del digest', () => {
    const raw = JSON.stringify({
      ...advice(),
      eliminate: [
        { dimensionId: 'EMOTION', bucketKey: 'MISTAKE', text: 'existe, pero no es candidato' },
        { dimensionId: 'DIRECTION', bucketKey: 'SHORT', text: 'candidato' },
      ],
    });
    const result = normalizeAdvice(raw, digest);
    expect(result.eliminate.map(item => item.bucketKey)).toEqual(['SHORT']);
  });

  it('descarta una regla que sólo se puede cumplir conociendo el cierre', () => {
    const duration = { dimensionId: 'DURATION', bucketKey: 'M5_15' };
    const short = { dimensionId: 'DIRECTION', bucketKey: 'SHORT' };
    const raw = JSON.stringify({
      ...advice(),
      rules: [
        { text: 'Evita los trades de 5 a 15 min.', refs: [duration], intent: 'AVOID' },
        { text: 'Reduce los short.', refs: [duration, short], intent: 'AVOID' },
        { text: 'No muevas el stop.', refs: [duration], intent: 'OTHER' },
        { text: 'Sin evidencia.', refs: [], intent: 'PREFER' },
      ],
    });
    expect(normalizeAdvice(raw, digest).rules).toEqual([
      { text: 'Reduce los short.', refs: [short], intent: 'AVOID' },
      { text: 'No muevas el stop.', refs: [duration], intent: 'OTHER' },
      { text: 'Sin evidencia.', refs: [], intent: 'OTHER' },
    ]);
  });

  it('no presenta como fuga un grupo con muestra insuficiente', () => {
    const raw = JSON.stringify({
      ...advice(),
      leaks: [{ dimensionId: 'EMOTION', bucketKey: 'PARAM_ERROR', text: 'cuatro trades' }],
    });
    expect(normalizeAdvice(raw, digest).leaks).toHaveLength(0);
  });

  it('respeta el tope de caracteres de cada campo', () => {
    const raw = JSON.stringify({
      ...advice(),
      diagnosis: { text: 'palabra '.repeat(200), refs: [] },
      focus: { text: 'palabra '.repeat(200), refs: [] },
    });
    const result = normalizeAdvice(raw, digest);
    expect(result.diagnosis.text.length).toBeLessThanOrEqual(mentorAdviceLimits.diagnosisChars);
    expect(result.focus.text.length).toBeLessThanOrEqual(mentorAdviceLimits.focusChars);
  });

  it('rechaza una respuesta que no es JSON', () => {
    expect(() => normalizeAdvice('no soy json', digest)).toThrow();
  });
});

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Dimensiones del digest
// ---------------------------------------------------------------------------

export const MentorDimensionIdEnum = z.enum([
  'TRADE_TYPE',
  'EMOTION',
  'EXIT_REASON',
  'DIRECTION',
  'INSTRUMENT',
  'HOUR',
  'WEEKDAY',
  'CONTRACTS',
  'DURATION',
  'TRADE_ORDINAL',
  'PRIOR_OUTCOME',
  'R_RESULT',
  'MFE_CAPTURE',
]);
export type MentorDimensionId = z.infer<typeof MentorDimensionIdEnum>;

/**
 * Etiquetas de las dimensiones. No van en `enumLabels` porque ese mapa refleja
 * enums de Prisma y `MentorDimensionId` no lo es.
 */
export const mentorDimensionLabels: Record<MentorDimensionId, string> = {
  TRADE_TYPE: 'Tipo de trade',
  EMOTION: 'Emoción',
  EXIT_REASON: 'Motivo de salida',
  DIRECTION: 'Dirección',
  INSTRUMENT: 'Instrumento',
  HOUR: 'Hora de entrada',
  WEEKDAY: 'Día de la semana',
  CONTRACTS: 'Contratos',
  DURATION: 'Duración',
  TRADE_ORDINAL: 'Orden del día',
  PRIOR_OUTCOME: 'Resultado previo',
  R_RESULT: 'Resultado en R',
  MFE_CAPTURE: 'Aprovechamiento del MFE',
};

/** Trades mínimos para concluir algo de un grupo o de una métrica. */
export const mentorMinimumSample = 10;

/** Trades mínimos del periodo para juzgar si una regla se cumplió. */
export const mentorFollowUpMinimumTrades = 5;

/** Bucket de los trades que no aportan una observación válida de esa dimensión. */
export const mentorUnreviewedBucketKey = 'UNREVIEWED';

export const MentorConfidenceEnum = z.enum(['HIGH', 'MEDIUM', 'LOW']);
export type MentorConfidence = z.infer<typeof MentorConfidenceEnum>;

/** Señal clara si el rango del neto medio excluye el cero; si no, es un indicio. */
export const MentorSignalEnum = z.enum(['CLEAR', 'UNCLEAR']);
export type MentorSignal = z.infer<typeof MentorSignalEnum>;

/** Resultado de la operación anterior del mismo día; nunca acumulativo. */
export const MentorPriorOutcomeEnum = z.enum([
  'FIRST_OF_DAY',
  'AFTER_WIN',
  'AFTER_ONE_LOSS',
  'AFTER_TWO_PLUS_LOSSES',
]);
export type MentorPriorOutcome = z.infer<typeof MentorPriorOutcomeEnum>;

// ---------------------------------------------------------------------------
// Digest determinista
// ---------------------------------------------------------------------------

export const MentorBucketSchema = z.object({
  key: z.string(),
  label: z.string(),
  trades: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  /** Trades dentro del umbral de scratch; no entran en winRate ni en profitFactor. */
  breakEven: z.number().int().nonnegative(),
  /** El fee de data no es imputable a un bucket: nunca está descontado aquí. */
  netBeforeDataFees: z.string(),
  winRate: z.number(),
  avgWin: z.string(),
  avgLoss: z.string(),
  /** Neto medio por trade del bucket, antes del fee de data. */
  expectancy: z.string(),
  /** null cuando no hay pérdidas pero sí ganancias, igual que en Insights. */
  profitFactor: z.number().nullable(),
  /** Peso del bucket sobre el P&L absoluto de la dimensión; null si ese total es 0. */
  sharePct: z.number().nullable(),
  /** Cuánto del P&L absoluto del bucket explica un solo trade; null si es 0. */
  topTradeConcentrationPct: z.number().nullable(),
  /** Neto medio ± 2 errores estándar; null si no hay muestra para medirlo. */
  expectancyRange: z.object({ low: z.string(), high: z.string() }).nullable(),
  confidence: MentorConfidenceEnum,
  /** null en los informes de la versión 1, que no lo calculaban. */
  signal: MentorSignalEnum.nullable(),
});
export type MentorBucket = z.infer<typeof MentorBucketSchema>;

export const MentorDimensionSchema = z.object({
  id: MentorDimensionIdEnum,
  label: z.string(),
  actionable: z.boolean(),
  buckets: z.array(MentorBucketSchema),
});
export type MentorDimension = z.infer<typeof MentorDimensionSchema>;

export const MentorOverallSchema = z.object({
  trades: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  breakEven: z.number().int().nonnegative(),
  grossPnl: z.string(),
  commission: z.string(),
  /** Suma de los netos de los trades, sin tocar el fee de data. */
  netBeforeDataFees: z.string(),
  /** netBeforeDataFees − dataFees. Es el neto que muestra el dashboard. */
  netAfterDataFees: z.string(),
  /** Fee de data del periodo, como costo positivo. */
  dataFees: z.string(),
  winRate: z.number(),
  profitFactor: z.number().nullable(),
  expectancy: z.string(),
  avgWin: z.string(),
  avgLoss: z.string(),
  largestWin: z.string(),
  largestLoss: z.string(),
  avgDurationSeconds: z.number().int().nonnegative(),
  tradingDays: z.number().int().nonnegative(),
  avgTradesPerDay: z.number(),
  bestDayNet: z.string(),
  worstDayNet: z.string(),
});
export type MentorOverall = z.infer<typeof MentorOverallSchema>;

/** Ventana de la que salen dimensiones, comportamiento, candidatos, series y notas. */
export const MentorEvidenceSchema = z.object({
  label: z.string(),
  from: z.string(),
  to: z.string(),
  trades: z.number().int().nonnegative(),
  netBeforeDataFees: z.string(),
  previous: MentorOverallSchema.nullable(),
});
export type MentorEvidence = z.infer<typeof MentorEvidenceSchema>;

export const MentorBehaviorSchema = z.object({
  overtrading: z.object({
    avgTradesPerDay: z.number(),
    maxTradesInDay: z.number().int().nonnegative(),
    /** Días con más trades que la media del periodo. */
    highVolumeDays: z.number().int().nonnegative(),
    netOnHighVolumeDays: z.string(),
    netOnNormalVolumeDays: z.string(),
  }),
  tilt: z.object({
    netAfterWin: z.string(),
    netAfterLoss: z.string(),
    avgContractsAfterWin: z.number(),
    avgContractsAfterLoss: z.number(),
    /** Segundos hasta la siguiente entrada del mismo día; null sin muestra. */
    avgSecondsToNextAfterWin: z.number().int().nonnegative().nullable(),
    avgSecondsToNextAfterLoss: z.number().int().nonnegative().nullable(),
  }),
  discipline: z.object({
    manualExitPct: z.number(),
    initialStopPct: z.number(),
    targetExitPct: z.number(),
    withoutEntryReasonPct: z.number(),
    /** Cuota de trades cargados a mano, con emoción y salida reales. */
    reviewedPct: z.number(),
  }),
});
export type MentorBehavior = z.infer<typeof MentorBehaviorSchema>;

/**
 * Métricas de ejecución. Cada bloque es null sin muestra suficiente: un dato
 * que falta nunca se convierte en cero.
 */
export const MentorExecutionSchema = z.object({
  /** Trades de la evidencia que aportan cada dato, sobre el total. */
  coverage: z.object({
    trades: z.number().int().nonnegative(),
    withRisk: z.number().int().nonnegative(),
    withTarget: z.number().int().nonnegative(),
    withMae: z.number().int().nonnegative(),
    withMfe: z.number().int().nonnegative(),
  }),
  risk: z
    .object({
      avgR: z.number(),
      avgWinR: z.number().nullable(),
      avgLossR: z.number().nullable(),
      avgPlannedReward: z.number().nullable(),
      stopsExceeded: z.number().int().nonnegative(),
      avgRiskMoney: z.string(),
      maxRiskMoney: z.string(),
    })
    .nullable(),
  excursion: z
    .object({
      winnersCapturePct: z.number().nullable(),
      avgMaeWinners: z.number().nullable(),
      avgMaeLosers: z.number().nullable(),
      /** Perdedores con MFE; null sin muestra de MFE, aunque la haya de MAE. */
      losers: z.number().int().nonnegative().nullable(),
      losersOnceGreen: z.number().int().nonnegative().nullable(),
    })
    .nullable(),
});
export type MentorExecution = z.infer<typeof MentorExecutionSchema>;

export const MentorTradeNoteSchema = z.object({
  tradeId: z.string(),
  /** Día UTC de `enteredAt`. */
  date: z.string(),
  net: z.string(),
  /** null cuando el trade es importado: el valor guardado es relleno, no dato. */
  emotion: z.string().nullable(),
  exitReason: z.string().nullable(),
  entryReason: z.string().nullable(),
  notes: z.string().nullable(),
});
export type MentorTradeNote = z.infer<typeof MentorTradeNoteSchema>;

export const MentorSessionNoteSchema = z.object({
  date: z.string(),
  mood: z.string().nullable(),
  notes: z.string(),
});
export type MentorSessionNote = z.infer<typeof MentorSessionNoteSchema>;

export const MentorNotesSchema = z.object({
  trades: z.array(MentorTradeNoteSchema),
  sessions: z.array(MentorSessionNoteSchema),
  /** true si el presupuesto de contexto obligó a recortar texto libre. */
  truncated: z.boolean(),
});
export type MentorNotes = z.infer<typeof MentorNotesSchema>;

export const MentorDailySchema = z.object({
  date: z.string(),
  trades: z.number().int().nonnegative(),
  net: z.string(),
  winRate: z.number(),
});
export type MentorDaily = z.infer<typeof MentorDailySchema>;

export const MentorMonthlySchema = z.object({
  month: z.string(),
  trades: z.number().int().nonnegative(),
  net: z.string(),
  winRate: z.number(),
});
export type MentorMonthly = z.infer<typeof MentorMonthlySchema>;

export const MentorSourceMixSchema = z.object({
  manual: z.number().int().nonnegative(),
  imported: z.number().int().nonnegative(),
  importedPct: z.number(),
});
export type MentorSourceMix = z.infer<typeof MentorSourceMixSchema>;

/**
 * Contrafáctico determinista por bucket: qué habría quedado sin sus trades.
 * Sólo buckets accionables, perdedores y con confianza HIGH o MEDIUM.
 */
export const MentorEliminateCandidateSchema = z.object({
  dimensionId: MentorDimensionIdEnum,
  bucketKey: z.string(),
  label: z.string(),
  dimensionLabel: z.string(),
  trades: z.number().int().nonnegative(),
  netBeforeDataFees: z.string(),
  netWithoutBucket: z.string(),
  delta: z.string(),
  confidence: MentorConfidenceEnum,
  signal: MentorSignalEnum.nullable(),
});
export type MentorEliminateCandidate = z.infer<typeof MentorEliminateCandidateSchema>;

export const MentorPreviousAdviceSchema = z.object({
  reportId: z.string(),
  periodLabel: z.string(),
  diagnosis: z.string(),
  rules: z.array(z.string()),
  focus: z.string(),
});
export type MentorPreviousAdvice = z.infer<typeof MentorPreviousAdviceSchema>;

/** Qué pide una regla sobre el grupo que cita: evitarlo, priorizarlo u otra cosa. */
export const MentorRuleIntentEnum = z.enum(['AVOID', 'PREFER', 'OTHER']);
export type MentorRuleIntent = z.infer<typeof MentorRuleIntentEnum>;

export const MentorFollowUpStatusEnum = z.enum(['KEPT', 'PARTIAL', 'BROKEN', 'UNKNOWN']);
export type MentorFollowUpStatus = z.infer<typeof MentorFollowUpStatusEnum>;

/** Peso y resultado de un grupo en uno de los dos momentos comparados. */
export const MentorFollowUpStatsSchema = z.object({
  trades: z.number().int().nonnegative(),
  /** Cuota de los trades de ese momento que cayó en el grupo. */
  tradesPct: z.number(),
  netBeforeDataFees: z.string(),
  expectancy: z.string(),
});
export type MentorFollowUpStats = z.infer<typeof MentorFollowUpStatsSchema>;

/** Regla del informe anterior contra lo que pasó después; la IA no la califica. */
export const MentorFollowUpSchema = z.object({
  rule: z.string(),
  intent: MentorRuleIntentEnum,
  dimensionId: MentorDimensionIdEnum,
  bucketKey: z.string(),
  label: z.string(),
  dimensionLabel: z.string(),
  before: MentorFollowUpStatsSchema,
  /** null si en el periodo nadie registró el dato que mide la regla. */
  after: MentorFollowUpStatsSchema.nullable(),
  status: MentorFollowUpStatusEnum,
});
export type MentorFollowUp = z.infer<typeof MentorFollowUpSchema>;

export const MentorPeriodSchema = z.object({
  label: z.string(),
  from: z.string(),
  to: z.string(),
  month: z.string().nullable(),
  year: z.number().int().nullable(),
});
export type MentorPeriod = z.infer<typeof MentorPeriodSchema>;

export const MentorDigestSchema = z.object({
  digestVersion: z.number().int(),
  generatedAt: z.string(),
  period: MentorPeriodSchema,
  accountIds: z.array(z.string()),
  accountSetKey: z.string(),
  accountLabel: z.string(),
  currency: z.string(),
  /** true si el alcance mezcla monedas distintas: bloquea la generación. */
  mixedCurrencies: z.boolean(),
  overall: MentorOverallSchema,
  evidence: MentorEvidenceSchema,
  dimensions: z.array(MentorDimensionSchema),
  behavior: MentorBehaviorSchema,
  execution: MentorExecutionSchema.nullable(),
  eliminateCandidates: z.array(MentorEliminateCandidateSchema),
  daily: z.array(MentorDailySchema),
  monthly: z.array(MentorMonthlySchema),
  notes: MentorNotesSchema,
  sourceMix: MentorSourceMixSchema,
  previousAdvice: MentorPreviousAdviceSchema.nullable(),
  followUp: z.array(MentorFollowUpSchema),
  dataGaps: z.array(z.string()),
  truncation: z.object({
    daily: z.boolean(),
    monthly: z.boolean(),
    notes: z.boolean(),
  }),
});
export type MentorDigest = z.infer<typeof MentorDigestSchema>;

// ---------------------------------------------------------------------------
// Consejo generado por el modelo
// ---------------------------------------------------------------------------

/**
 * Topes por campo. La suma da ~1180 caracteres, del orden de 200 palabras.
 * No se envían al proveedor: viven en el prompt y en la normalización local.
 */
export const mentorAdviceLimits = {
  diagnosisChars: 240,
  leakChars: 120,
  eliminateChars: 120,
  ruleChars: 80,
  focusChars: 100,
  maxLeaks: 3,
  maxEliminate: 2,
  maxRules: 3,
  /** Presupuesto duro sobre la suma de todo el texto generado. */
  maxWords: 200,
} as const;

export const MentorRefSchema = z.object({
  dimensionId: MentorDimensionIdEnum,
  bucketKey: z.string(),
});
export type MentorRef = z.infer<typeof MentorRefSchema>;

/** Afirmación con las referencias al digest que la sostienen. */
export const MentorStatementStructureSchema = z.object({
  text: z.string(),
  refs: z.array(MentorRefSchema),
});

/** Regla con su intención, para poder comprobar después si se cumplió. */
export const MentorRuleStructureSchema = MentorStatementStructureSchema.extend({
  intent: MentorRuleIntentEnum,
});

/** Fuga o candidato a eliminar: el bucket es la referencia y aporta las cifras. */
export const MentorFindingStructureSchema = z.object({
  dimensionId: MentorDimensionIdEnum,
  bucketKey: z.string(),
  text: z.string(),
});

/**
 * Contrato estructural, sin límites de longitud: es con el que se parsea la
 * respuesta cruda del proveedor y del que se deriva su JSON Schema.
 */
export const MentorAdviceStructureSchema = z.object({
  diagnosis: MentorStatementStructureSchema,
  leaks: z.array(MentorFindingStructureSchema),
  eliminate: z.array(MentorFindingStructureSchema),
  rules: z.array(MentorRuleStructureSchema),
  focus: MentorStatementStructureSchema,
});
export type MentorAdviceStructure = z.infer<typeof MentorAdviceStructureSchema>;

export const MentorStatementSchema = MentorStatementStructureSchema.extend({
  text: z.string().min(1),
});
export type MentorStatement = z.infer<typeof MentorStatementSchema>;

export const MentorFindingSchema = MentorFindingStructureSchema.extend({
  text: z.string().min(1).max(mentorAdviceLimits.leakChars),
});
export type MentorFinding = z.infer<typeof MentorFindingSchema>;

/** Contrato de dominio: se valida después de normalizar, y es lo que se persiste. */
export const MentorAdviceSchema = z.object({
  diagnosis: MentorStatementSchema.extend({
    text: z.string().min(1).max(mentorAdviceLimits.diagnosisChars),
  }),
  leaks: z.array(MentorFindingSchema).max(mentorAdviceLimits.maxLeaks),
  eliminate: z
    .array(
      MentorFindingSchema.extend({
        text: z.string().min(1).max(mentorAdviceLimits.eliminateChars),
      }),
    )
    .max(mentorAdviceLimits.maxEliminate),
  rules: z
    .array(
      MentorRuleStructureSchema.extend({
        text: z.string().min(1).max(mentorAdviceLimits.ruleChars),
      }),
    )
    .max(mentorAdviceLimits.maxRules),
  focus: MentorStatementSchema.extend({
    text: z.string().min(1).max(mentorAdviceLimits.focusChars),
  }),
});
export type MentorAdvice = z.infer<typeof MentorAdviceSchema>;

// ---------------------------------------------------------------------------
// Informes persistidos
// ---------------------------------------------------------------------------

export const MentorReportStatusEnum = z.enum(['PENDING', 'OK', 'NO_ADVICE', 'FAILED']);
export type MentorReportStatus = z.infer<typeof MentorReportStatusEnum>;

/** Fila del historial: sin digest ni advice, para que el listado pese poco. */
export const MentorReportSummarySchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  periodLabel: z.string(),
  periodFrom: z.string(),
  periodTo: z.string(),
  accountLabel: z.string(),
  status: MentorReportStatusEnum,
  model: z.string().nullable(),
  trades: z.number().int().nonnegative(),
  netBeforeDataFees: z.string(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  estimatedCostUsd: z.string().nullable(),
});
export type MentorReportSummary = z.infer<typeof MentorReportSummarySchema>;

export const MentorReportSchema = MentorReportSummarySchema.extend({
  digest: MentorDigestSchema,
  advice: MentorAdviceSchema.nullable(),
  /** true si se sirvió del cache por hash, sin llamar al proveedor. */
  cached: z.boolean(),
});
export type MentorReport = z.infer<typeof MentorReportSchema>;

export const MentorStatusSchema = z.object({
  /** Hay API key y modelo configurados: se puede generar consejo. */
  enabled: z.boolean(),
  model: z.string().nullable(),
  minTrades: z.number().int().nonnegative(),
  dailyLimit: z.number().int().nonnegative(),
  usedToday: z.number().int().nonnegative(),
  monthReports: z.number().int().nonnegative(),
  monthInputTokens: z.number().int().nonnegative(),
  monthOutputTokens: z.number().int().nonnegative(),
  monthEstimatedCostUsd: z.string(),
});
export type MentorStatus = z.infer<typeof MentorStatusSchema>;

// ---------------------------------------------------------------------------
// Entradas de la API
// ---------------------------------------------------------------------------

export const MentorPeriodQuerySchema = z.object({
  accountId: z.string().uuid().optional(),
  /** YYYY-MM. Gana sobre `year`; sin ninguno de los dos, el periodo es todo. */
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  year: z.coerce.number().int().min(1900).max(3000).optional(),
});
export type MentorPeriodQuery = z.infer<typeof MentorPeriodQuerySchema>;

export const GenerateMentorReportSchema = z.object({
  accountId: z.string().uuid().optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  year: z.number().int().min(1900).max(3000).optional(),
  /** El usuario aceptó que las notas de la evidencia se envíen al proveedor. */
  consent: z.literal(true),
});
export type GenerateMentorReportDto = z.infer<typeof GenerateMentorReportSchema>;

/** Código que el frontend necesita para pintar un vacío informativo, no un error. */
export const mentorNotEnoughTradesCode = 'NOT_ENOUGH_TRADES';

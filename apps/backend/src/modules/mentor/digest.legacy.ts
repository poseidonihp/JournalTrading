import type { MentorDigest } from '@journal/shared-types';

/** Primera versión del digest con ventana de evidencia y señal por bucket. */
const evidenceDigestVersion = 2;

/**
 * Completa un digest guardado por una versión anterior para poder abrirlo.
 * @param {unknown} stored - Columna `digest` cruda
 * @returns {MentorDigest}
 */
export function upgradeDigest(stored: unknown): MentorDigest {
  const digest = stored as MentorDigest;
  if (digest.digestVersion >= evidenceDigestVersion) {
    return digest;
  }
  const { period, overall } = digest;
  return {
    ...digest,
    evidence: {
      label: period.label,
      from: period.from,
      to: period.to,
      trades: overall.trades,
      netBeforeDataFees: overall.netBeforeDataFees,
      previous: null,
    },
    execution: null,
    followUp: [],
    dimensions: digest.dimensions.map(dimension => ({
      ...dimension,
      actionable: true,
      buckets: dimension.buckets.map(bucket => ({
        ...bucket,
        expectancyRange: null,
        signal: null,
      })),
    })),
    eliminateCandidates: digest.eliminateCandidates.map(candidate => ({
      ...candidate,
      signal: null,
    })),
  };
}

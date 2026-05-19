import type { ScoringResult } from "../types/domain.ts";
import type { DatasetSummary, PlannedClaim } from "../types/planning.ts";

export interface ConfusionMatrix {
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
}

export interface MetricsReport {
  datasetSummary: DatasetSummary;
  processedClaims: number;
  flaggedClaims: number;
  precision: number;
  recall: number;
  falsePositiveRate: number;
  averageRiskScore: number;
  averageFlaggedRiskScore: number;
  confusionMatrix: ConfusionMatrix;
  targets: {
    minimumRecall: number;
    maximumFalsePositiveRate: number;
    recallMet: boolean;
    falsePositiveRateMet: boolean;
  };
}

function roundMetric(value: number): number {
  return Number(value.toFixed(4));
}

export function computeMetrics(dataset: PlannedClaim[], results: ScoringResult[], datasetSummary: DatasetSummary): MetricsReport {
  const resultById = new Map(results.map((result) => [result.claim_id, result]));
  const confusionMatrix: ConfusionMatrix = {
    truePositives: 0,
    falsePositives: 0,
    trueNegatives: 0,
    falseNegatives: 0
  };

  let totalRiskScore = 0;
  let flaggedRiskScore = 0;
  let flaggedClaims = 0;

  for (const claim of dataset) {
    const result = resultById.get(claim.claim_id);
    const predictedFraud = Boolean(result?.is_flagged);
    const actualFraud = claim.groundTruth.isFraud;

    totalRiskScore += result?.risk_score ?? 0;
    if (predictedFraud) {
      flaggedClaims += 1;
      flaggedRiskScore += result?.risk_score ?? 0;
    }

    if (actualFraud && predictedFraud) {
      confusionMatrix.truePositives += 1;
    } else if (!actualFraud && predictedFraud) {
      confusionMatrix.falsePositives += 1;
    } else if (actualFraud && !predictedFraud) {
      confusionMatrix.falseNegatives += 1;
    } else {
      confusionMatrix.trueNegatives += 1;
    }
  }

  const precisionDenominator = confusionMatrix.truePositives + confusionMatrix.falsePositives;
  const recallDenominator = confusionMatrix.truePositives + confusionMatrix.falseNegatives;
  const falsePositiveDenominator = confusionMatrix.falsePositives + confusionMatrix.trueNegatives;
  const precision = precisionDenominator === 0 ? 0 : confusionMatrix.truePositives / precisionDenominator;
  const recall = recallDenominator === 0 ? 0 : confusionMatrix.truePositives / recallDenominator;
  const falsePositiveRate = falsePositiveDenominator === 0 ? 0 : confusionMatrix.falsePositives / falsePositiveDenominator;
  const minimumRecall = 0.7;
  const maximumFalsePositiveRate = 0.2;

  return {
    datasetSummary,
    processedClaims: results.length,
    flaggedClaims,
    precision: roundMetric(precision),
    recall: roundMetric(recall),
    falsePositiveRate: roundMetric(falsePositiveRate),
    averageRiskScore: roundMetric(results.length === 0 ? 0 : totalRiskScore / results.length),
    averageFlaggedRiskScore: roundMetric(flaggedClaims === 0 ? 0 : flaggedRiskScore / flaggedClaims),
    confusionMatrix,
    targets: {
      minimumRecall,
      maximumFalsePositiveRate,
      recallMet: recall >= minimumRecall,
      falsePositiveRateMet: falsePositiveRate <= maximumFalsePositiveRate
    }
  };
}

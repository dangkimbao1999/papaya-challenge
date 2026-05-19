import type { ScoringResult } from "../types/domain.ts";
import type { PlannedClaim } from "../types/planning.ts";
import { writeArtifacts } from "./ArtifactWriter.ts";
import { computeMetrics, type MetricsReport } from "./metrics.ts";

export class PipelineRunRecorder {
  private readonly dataset: PlannedClaim[];
  private readonly results = new Map<string, ScoringResult>();

  constructor(dataset: PlannedClaim[]) {
    this.dataset = dataset;
  }

  record(claim: PlannedClaim, result: ScoringResult): void {
    this.results.set(claim.claim_id, result);
  }

  getRankedResults(): ScoringResult[] {
    return [...this.results.values()].sort((left, right) => {
      if (left.risk_score !== right.risk_score) {
        return right.risk_score - left.risk_score;
      }

      return left.claim_id.localeCompare(right.claim_id);
    });
  }

  async finalize(outputDir: string): Promise<MetricsReport> {
    const rankedResults = this.getRankedResults();
    const metrics = computeMetrics(this.dataset, rankedResults, {
      totalClaims: this.dataset.length,
      totalFraudClaims: this.dataset.filter((claim) => claim.groundTruth.isFraud).length,
      totalLegitimateClaims: this.dataset.filter((claim) => !claim.groundTruth.isFraud).length,
      uniqueMembers: new Set(this.dataset.map((claim) => claim.member_id)).size,
      uniqueProviders: new Set(this.dataset.map((claim) => claim.provider_id)).size,
      fraudBreakdown: this.dataset.reduce(
        (accumulator, claim) => {
          if (claim.groundTruth.primaryRule !== "legitimate") {
            accumulator[claim.groundTruth.primaryRule] += 1;
          }
          return accumulator;
        },
        {
          duplicate_claim: 0,
          rapid_resubmission: 0,
          upcoding: 0,
          unbundling: 0,
          phantom_billing: 0,
          weekend_anomaly: 0,
          diagnosis_procedure_mismatch: 0,
          amount_clustering: 0
        }
      )
    });

    await writeArtifacts({
      outputDir,
      dataset: this.dataset,
      scoredResults: rankedResults,
      metrics
    });

    return metrics;
  }
}

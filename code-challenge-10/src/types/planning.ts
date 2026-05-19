import type { Claim } from "./domain.ts";
import type { RuleId } from "./rules.ts";

export interface GroundTruthLabel {
  isFraud: boolean;
  primaryRule: RuleId | "legitimate";
  triggeredRules: RuleId[];
  scenarioId: string;
}

export interface PlannedClaim extends Claim {
  groundTruth: GroundTruthLabel;
}

export interface DatasetSummary {
  totalClaims: number;
  totalFraudClaims: number;
  totalLegitimateClaims: number;
  uniqueMembers: number;
  uniqueProviders: number;
  fraudBreakdown: Record<RuleId, number>;
}

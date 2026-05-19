import type { RuleConfigRecord } from "../types/rules.ts";

export const RULE_CONFIG: RuleConfigRecord = {
  duplicate_claim: { weight: 18, severity: 4 },
  rapid_resubmission: { weight: 12, severity: 3, windowDays: 7 },
  upcoding: { weight: 20, severity: 5, sigmaThreshold: 2, minSampleSize: 20 },
  unbundling: { weight: 14, severity: 4 },
  phantom_billing: { weight: 20, severity: 5, dailyClaimThreshold: 30 },
  weekend_anomaly: { weight: 10, severity: 3, historicalWeekendRatioThreshold: 0.05 },
  diagnosis_procedure_mismatch: { weight: 16, severity: 4 },
  amount_clustering: { weight: 8, severity: 2, minAmount: 47500, maxAmount: 49999 }
};

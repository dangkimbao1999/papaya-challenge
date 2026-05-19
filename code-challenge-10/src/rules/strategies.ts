import type { RuleEvaluationResult, StrategyMap } from "../types/rules.ts";

function formatAmount(amount: number): string {
  return Number(amount).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function calculateStdDev(stats: { count: number; m2: number } | undefined): number {
  if (!stats || stats.count < 2) {
    return 0;
  }

  return Math.sqrt(stats.m2 / (stats.count - 1));
}

function notTriggered(): RuleEvaluationResult {
  return { triggered: false, evidence: "" };
}

export const RULE_STRATEGIES: StrategyMap = {
  duplicate_claim(currentClaim, cacheState) {
    if (cacheState.duplicateCount === 0) {
      return notTriggered();
    }

    return {
      triggered: true,
      evidence: `Duplicate key ${cacheState.duplicateKey} already seen ${cacheState.duplicateCount} time(s) before current claim ${currentClaim.claim_id}`
    };
  },

  rapid_resubmission(currentClaim, cacheState, ruleConfig) {
    if (cacheState.recentDiagnosisHistory.length === 0) {
      return notTriggered();
    }

    const previousClaim = cacheState.recentDiagnosisHistory.at(-1);
    if (!previousClaim) {
      return notTriggered();
    }

    const daysApart = Math.max(
      0,
      Math.floor((new Date(currentClaim.claim_date).getTime() - new Date(previousClaim.claim_date).getTime()) / (24 * 60 * 60 * 1000))
    );

    return {
      triggered: true,
      evidence: `Member ${currentClaim.member_id} resubmitted diagnosis ${currentClaim.diagnosis_code} after ${daysApart} day(s), inside ${ruleConfig.windowDays ?? 7}-day window; previous claim ${previousClaim.claim_id}`
    };
  },

  upcoding(currentClaim, cacheState, ruleConfig) {
    if (currentClaim.procedure_codes.length !== 1) {
      return notTriggered();
    }

    const stats = cacheState.procedureStats;
    const minSampleSize = ruleConfig.minSampleSize ?? 5;
    const sigmaThreshold = ruleConfig.sigmaThreshold ?? 2;

    if (!stats || stats.count < minSampleSize) {
      return notTriggered();
    }

    const stdDev = calculateStdDev(stats);
    if (stdDev === 0) {
      return notTriggered();
    }

    const thresholdAmount = stats.mean + sigmaThreshold * stdDev;
    if (currentClaim.submitted_amount <= thresholdAmount) {
      return notTriggered();
    }

    const zScore = (currentClaim.submitted_amount - stats.mean) / stdDev;
    return {
      triggered: true,
      evidence: `Amount ${formatAmount(currentClaim.submitted_amount)} for procedure ${cacheState.anchorProcedureCode} exceeds benchmark mean ${formatAmount(stats.mean)} by ${zScore.toFixed(2)} standard deviations (threshold ${formatAmount(thresholdAmount)})`
    };
  },

  unbundling(currentClaim, cacheState) {
    const procedures = new Set(currentClaim.procedure_codes);

    for (const [bundleCode, components] of Object.entries(cacheState.bundleDefinitions)) {
      const containsAllComponents = components.every((code) => procedures.has(code));
      const alreadyBundled = procedures.has(bundleCode);

      if (containsAllComponents && !alreadyBundled) {
        return {
          triggered: true,
          evidence: `Procedures ${components.join(", ")} were billed separately although bundled code ${bundleCode} exists`
        };
      }
    }

    return notTriggered();
  },

  phantom_billing(currentClaim, cacheState, ruleConfig) {
    const projectedCount = cacheState.providerDayCount + 1;
    const dailyClaimThreshold = ruleConfig.dailyClaimThreshold ?? 30;

    if (projectedCount <= dailyClaimThreshold) {
      return notTriggered();
    }

    return {
      triggered: true,
      evidence: `Provider ${currentClaim.provider_id} reached ${projectedCount} claims on ${currentClaim.claim_date}, exceeding daily threshold ${dailyClaimThreshold}`
    };
  },

  weekend_anomaly(currentClaim, cacheState, ruleConfig) {
    const procedureMetadata = cacheState.procedureCatalog[cacheState.anchorProcedureCode];
    const weekendRatioThreshold = ruleConfig.historicalWeekendRatioThreshold ?? 0.05;

    if (!currentClaim.is_weekend || !procedureMetadata?.surgical) {
      return notTriggered();
    }

    const { totalClaims, weekendClaims } = cacheState.providerWeekendStats;
    if (totalClaims === 0) {
      return notTriggered();
    }

    const weekendRatio = weekendClaims / totalClaims;
    if (weekendRatio >= weekendRatioThreshold) {
      return notTriggered();
    }

    return {
      triggered: true,
      evidence: `Weekend surgical claim for provider ${currentClaim.provider_id} with historical weekend ratio ${(weekendRatio * 100).toFixed(2)}%, below threshold ${(weekendRatioThreshold * 100).toFixed(2)}%`
    };
  },

  diagnosis_procedure_mismatch(currentClaim, cacheState) {
    const allowedProcedures = new Set(cacheState.diagnosisProcedureMap[currentClaim.diagnosis_code] ?? []);
    const invalidProcedures = currentClaim.procedure_codes.filter((code) => !allowedProcedures.has(code));

    if (invalidProcedures.length === 0) {
      return notTriggered();
    }

    return {
      triggered: true,
      evidence: `Diagnosis ${currentClaim.diagnosis_code} is not clinically mapped to procedure(s) ${invalidProcedures.join(", ")}`
    };
  },

  amount_clustering(currentClaim, cacheState, ruleConfig) {
    const minAmount = ruleConfig.minAmount ?? 47500;
    const maxAmount = ruleConfig.maxAmount ?? 49999;

    if (currentClaim.submitted_amount < minAmount || currentClaim.submitted_amount > maxAmount) {
      return notTriggered();
    }

    const proximity = (currentClaim.submitted_amount / cacheState.autoApprovalThreshold) * 100;
    return {
      triggered: true,
      evidence: `Amount ${formatAmount(currentClaim.submitted_amount)} sits at ${proximity.toFixed(2)}% of auto-approval threshold ${formatAmount(cacheState.autoApprovalThreshold)}`
    };
  }
};

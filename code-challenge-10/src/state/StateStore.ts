import {
  AUTO_APPROVAL_THRESHOLD,
  BUNDLE_DEFINITIONS,
  DIAGNOSIS_PROCEDURE_MAP,
  PROCEDURE_CATALOG
} from "../config/referenceData.ts";
import { RULE_CONFIG } from "../config/ruleConfig.ts";
import type {
  BundleDefinitions,
  Claim,
  DiagnosisProcedureMap,
  MemberDiagnosisHistoryEntry,
  ProcedureCatalog,
  ProcedureStats,
  ProviderWeekendStats
} from "../types/domain.ts";
import type { CacheSnapshot } from "../types/rules.ts";
import { differenceInDays, toDateKey } from "../utils/date.ts";

function getAnchorProcedureCode(claim: Claim): string {
  return claim.procedure_codes[0] ?? "UNKNOWN";
}

export class StateStore {
  private duplicateIndex = new Map<string, string[]>();
  private memberDiagnosisHistory = new Map<string, MemberDiagnosisHistoryEntry[]>();
  private providerDayCounts = new Map<string, number>();
  private providerWeekendStats = new Map<string, ProviderWeekendStats>();
  private procedureStats = new Map<string, ProcedureStats>();
  private bundleDefinitions: BundleDefinitions = BUNDLE_DEFINITIONS;
  private diagnosisProcedureMap: DiagnosisProcedureMap = DIAGNOSIS_PROCEDURE_MAP;
  private procedureCatalog: ProcedureCatalog = PROCEDURE_CATALOG;
  private autoApprovalThreshold = AUTO_APPROVAL_THRESHOLD;

  getSnapshotForClaim(claim: Claim): CacheSnapshot {
    const duplicateKey = this.buildDuplicateKey(claim);
    const historyKey = this.buildMemberDiagnosisKey(claim);
    const providerDayKey = this.buildProviderDayKey(claim);
    const anchorProcedureCode = getAnchorProcedureCode(claim);
    const procedureStats = this.procedureStats.get(anchorProcedureCode);
    const providerWeekendStats = this.providerWeekendStats.get(claim.provider_id) ?? { totalClaims: 0, weekendClaims: 0 };
    const recentDiagnosisHistory = (this.memberDiagnosisHistory.get(historyKey) ?? []).filter((entry) => {
      const ageInDays = differenceInDays(claim.claim_date, entry.claim_date);
      return ageInDays >= 0 && ageInDays <= (RULE_CONFIG.rapid_resubmission.windowDays ?? 7);
    });

    return {
      duplicateKey,
      duplicateCount: (this.duplicateIndex.get(duplicateKey) ?? []).length,
      recentDiagnosisHistory,
      providerDayKey,
      providerDayCount: this.providerDayCounts.get(providerDayKey) ?? 0,
      providerWeekendStats,
      procedureStats,
      anchorProcedureCode,
      bundleDefinitions: this.bundleDefinitions,
      diagnosisProcedureMap: this.diagnosisProcedureMap,
      procedureCatalog: this.procedureCatalog,
      autoApprovalThreshold: this.autoApprovalThreshold
    };
  }

  updateWithClaim(claim: Claim): void {
    const duplicateKey = this.buildDuplicateKey(claim);
    const historyKey = this.buildMemberDiagnosisKey(claim);
    const providerDayKey = this.buildProviderDayKey(claim);
    const anchorProcedureCode = getAnchorProcedureCode(claim);
    const weekendStats = this.providerWeekendStats.get(claim.provider_id) ?? { totalClaims: 0, weekendClaims: 0 };
    const procedureStats = this.procedureStats.get(anchorProcedureCode) ?? { count: 0, mean: 0, m2: 0 };

    const duplicateClaims = this.duplicateIndex.get(duplicateKey) ?? [];
    duplicateClaims.push(claim.claim_id);
    this.duplicateIndex.set(duplicateKey, duplicateClaims);

    const history = this.memberDiagnosisHistory.get(historyKey) ?? [];
    history.push({
      claim_id: claim.claim_id,
      claim_date: claim.claim_date,
      submitted_amount: claim.submitted_amount
    });
    this.memberDiagnosisHistory.set(historyKey, history);

    this.providerDayCounts.set(providerDayKey, (this.providerDayCounts.get(providerDayKey) ?? 0) + 1);

    weekendStats.totalClaims += 1;
    if (claim.is_weekend) {
      weekendStats.weekendClaims += 1;
    }
    this.providerWeekendStats.set(claim.provider_id, weekendStats);

    this.updateProcedureStats(procedureStats, claim.submitted_amount);
    this.procedureStats.set(anchorProcedureCode, procedureStats);
  }

  private buildDuplicateKey(claim: Claim): string {
    return [claim.member_id, claim.provider_id, toDateKey(claim.claim_date), claim.diagnosis_code].join("|");
  }

  private buildMemberDiagnosisKey(claim: Claim): string {
    return `${claim.member_id}|${claim.diagnosis_code}`;
  }

  private buildProviderDayKey(claim: Claim): string {
    return `${claim.provider_id}|${toDateKey(claim.claim_date)}`;
  }

  private updateProcedureStats(stats: ProcedureStats, amount: number): void {
    stats.count += 1;
    const delta = amount - stats.mean;
    stats.mean += delta / stats.count;
    const delta2 = amount - stats.mean;
    stats.m2 += delta * delta2;
  }
}

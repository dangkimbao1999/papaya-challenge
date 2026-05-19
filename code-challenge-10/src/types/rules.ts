import type {
  BundleDefinitions,
  Claim,
  DiagnosisProcedureMap,
  MemberDiagnosisHistoryEntry,
  ProcedureCatalog,
  ProcedureStats,
  ProviderWeekendStats
} from "./domain.ts";

export type RuleId =
  | "duplicate_claim"
  | "rapid_resubmission"
  | "upcoding"
  | "unbundling"
  | "phantom_billing"
  | "weekend_anomaly"
  | "diagnosis_procedure_mismatch"
  | "amount_clustering";

export interface RuleDefinition {
  weight: number;
  severity: number;
  windowDays?: number;
  sigmaThreshold?: number;
  minSampleSize?: number;
  dailyClaimThreshold?: number;
  historicalWeekendRatioThreshold?: number;
  minAmount?: number;
  maxAmount?: number;
}

export type RuleConfigRecord = Record<RuleId, RuleDefinition>;

export interface RuleEvaluationResult {
  triggered: boolean;
  evidence: string;
}

export interface CacheSnapshot {
  duplicateKey: string;
  duplicateCount: number;
  recentDiagnosisHistory: MemberDiagnosisHistoryEntry[];
  providerDayKey: string;
  providerDayCount: number;
  providerWeekendStats: ProviderWeekendStats;
  procedureStats: ProcedureStats | undefined;
  anchorProcedureCode: string;
  bundleDefinitions: BundleDefinitions;
  diagnosisProcedureMap: DiagnosisProcedureMap;
  procedureCatalog: ProcedureCatalog;
  autoApprovalThreshold: number;
}

export type RuleStrategy = (
  currentClaim: Claim,
  cacheState: CacheSnapshot,
  ruleConfig: RuleDefinition
) => RuleEvaluationResult;

export type StrategyMap = Record<RuleId, RuleStrategy>;

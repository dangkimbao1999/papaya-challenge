export type ClaimType = "OUTPATIENT" | "INPATIENT" | "DENTAL";

export interface Claim {
  claim_id: string;
  member_id: string;
  provider_id: string;
  provider_name: string;
  claim_date: string;
  claim_type: ClaimType;
  diagnosis_code: string;
  procedure_codes: string[];
  submitted_amount: number;
  is_weekend: boolean;
}

export interface ClaimFlag {
  rule_id: string;
  severity: number;
  evidence: string;
}

export interface ScoringResult {
  claim_id: string;
  is_flagged: boolean;
  risk_score: number;
  processed_at: string;
  flags: ClaimFlag[];
}

export interface ProcedureMetadata {
  description: string;
  claimType: ClaimType;
  surgical: boolean;
  meanAmount: number;
  stdDev: number;
}

export interface ProviderRecord {
  provider_id: string;
  provider_name: string;
  lowWeekendVolume: boolean;
}

export interface ProcedureStats {
  count: number;
  mean: number;
  m2: number;
}

export interface ProviderWeekendStats {
  totalClaims: number;
  weekendClaims: number;
}

export interface MemberDiagnosisHistoryEntry {
  claim_id: string;
  claim_date: string;
  submitted_amount: number;
}

export type ProcedureCatalog = Record<string, ProcedureMetadata>;
export type BundleDefinitions = Record<string, string[]>;
export type DiagnosisProcedureMap = Record<string, string[]>;

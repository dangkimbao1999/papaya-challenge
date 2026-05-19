import assert from "node:assert/strict";
import test from "node:test";

import { AUTO_APPROVAL_THRESHOLD, BUNDLE_DEFINITIONS, DIAGNOSIS_PROCEDURE_MAP, PROCEDURE_CATALOG } from "../src/config/referenceData.ts";
import { RULE_STRATEGIES } from "../src/rules/strategies.ts";
import type { Claim } from "../src/types/domain.ts";
import type { CacheSnapshot, RuleDefinition } from "../src/types/rules.ts";

function buildClaim(overrides: Partial<Claim> = {}): Claim {
  return {
    claim_id: "CLM-TEST-001",
    member_id: "MBR-0001",
    provider_id: "PRV-001",
    provider_name: "Provider 01",
    claim_date: "2024-06-03",
    claim_type: "OUTPATIENT",
    diagnosis_code: "I10",
    procedure_codes: ["P-1002"],
    submitted_amount: 3200,
    is_weekend: false,
    ...overrides
  };
}

function buildSnapshot(overrides: Partial<CacheSnapshot> = {}): CacheSnapshot {
  return {
    duplicateKey: "MBR-0001|PRV-001|2024-06-03|I10",
    duplicateCount: 0,
    recentDiagnosisHistory: [],
    providerDayKey: "PRV-001|2024-06-03",
    providerDayCount: 0,
    providerWeekendStats: { totalClaims: 10, weekendClaims: 0 },
    procedureStats: { count: 40, mean: 3200, m2: 39 * 400 * 400 },
    anchorProcedureCode: "P-1002",
    bundleDefinitions: BUNDLE_DEFINITIONS,
    diagnosisProcedureMap: DIAGNOSIS_PROCEDURE_MAP,
    procedureCatalog: PROCEDURE_CATALOG,
    autoApprovalThreshold: AUTO_APPROVAL_THRESHOLD,
    ...overrides
  };
}

const DEFAULT_RULE_CONFIG: RuleDefinition = {
  weight: 10,
  severity: 3,
  windowDays: 7,
  sigmaThreshold: 2,
  minSampleSize: 20,
  dailyClaimThreshold: 30,
  historicalWeekendRatioThreshold: 0.05,
  minAmount: 47500,
  maxAmount: 49999
};

test("duplicate claim strategy triggers when key already exists", () => {
  const evaluation = RULE_STRATEGIES.duplicate_claim(buildClaim(), buildSnapshot({ duplicateCount: 1 }), DEFAULT_RULE_CONFIG);
  assert.equal(evaluation.triggered, true);
});

test("duplicate claim strategy ignores first occurrence", () => {
  const evaluation = RULE_STRATEGIES.duplicate_claim(buildClaim(), buildSnapshot({ duplicateCount: 0 }), DEFAULT_RULE_CONFIG);
  assert.equal(evaluation.triggered, false);
});

test("rapid resubmission triggers inside seven-day window", () => {
  const evaluation = RULE_STRATEGIES.rapid_resubmission(
    buildClaim({ claim_date: "2024-06-07" }),
    buildSnapshot({
      recentDiagnosisHistory: [{ claim_id: "CLM-0009", claim_date: "2024-06-03", submitted_amount: 3100 }]
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("rapid resubmission ignores empty history", () => {
  const evaluation = RULE_STRATEGIES.rapid_resubmission(buildClaim(), buildSnapshot(), DEFAULT_RULE_CONFIG);
  assert.equal(evaluation.triggered, false);
});

test("upcoding triggers for single-procedure high z-score claim", () => {
  const evaluation = RULE_STRATEGIES.upcoding(
    buildClaim({ submitted_amount: 4300 }),
    buildSnapshot({
      procedureStats: { count: 50, mean: 3200, m2: 49 * 300 * 300 }
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("upcoding ignores multi-procedure claims", () => {
  const evaluation = RULE_STRATEGIES.upcoding(
    buildClaim({ procedure_codes: ["P-1002", "P-4002"], submitted_amount: 9000 }),
    buildSnapshot(),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

test("unbundling triggers when bundle components are billed separately", () => {
  const evaluation = RULE_STRATEGIES.unbundling(
    buildClaim({
      diagnosis_code: "Z00.00",
      procedure_codes: ["P-1001", "P-4001"],
      submitted_amount: 4800
    }),
    buildSnapshot({
      anchorProcedureCode: "P-1001"
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("unbundling ignores claim that already uses bundled code", () => {
  const evaluation = RULE_STRATEGIES.unbundling(
    buildClaim({
      diagnosis_code: "Z00.00",
      procedure_codes: ["P-1001", "P-4001", "B-5001"]
    }),
    buildSnapshot({
      anchorProcedureCode: "P-1001"
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

test("phantom billing triggers only after threshold is exceeded", () => {
  const evaluation = RULE_STRATEGIES.phantom_billing(
    buildClaim(),
    buildSnapshot({ providerDayCount: 30 }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("phantom billing does not trigger at threshold boundary", () => {
  const evaluation = RULE_STRATEGIES.phantom_billing(
    buildClaim(),
    buildSnapshot({ providerDayCount: 29 }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

test("weekend anomaly triggers for low-weekend surgical provider", () => {
  const evaluation = RULE_STRATEGIES.weekend_anomaly(
    buildClaim({
      claim_date: "2024-06-08",
      is_weekend: true,
      claim_type: "INPATIENT",
      diagnosis_code: "K35.80",
      procedure_codes: ["P-2001"]
    }),
    buildSnapshot({
      anchorProcedureCode: "P-2001",
      providerWeekendStats: { totalClaims: 25, weekendClaims: 0 }
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("weekend anomaly ignores providers with normal weekend ratio", () => {
  const evaluation = RULE_STRATEGIES.weekend_anomaly(
    buildClaim({
      claim_date: "2024-06-08",
      is_weekend: true,
      diagnosis_code: "K35.80",
      procedure_codes: ["P-2001"]
    }),
    buildSnapshot({
      anchorProcedureCode: "P-2001",
      providerWeekendStats: { totalClaims: 20, weekendClaims: 4 }
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

test("diagnosis-procedure mismatch triggers for invalid pairing", () => {
  const evaluation = RULE_STRATEGIES.diagnosis_procedure_mismatch(
    buildClaim({ diagnosis_code: "I10", procedure_codes: ["P-3002"] }),
    buildSnapshot({ anchorProcedureCode: "P-3002" }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("diagnosis-procedure mismatch accepts valid pairing", () => {
  const evaluation = RULE_STRATEGIES.diagnosis_procedure_mismatch(
    buildClaim({ diagnosis_code: "I10", procedure_codes: ["P-1002"] }),
    buildSnapshot(),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

test("amount clustering triggers inside threshold band", () => {
  const evaluation = RULE_STRATEGIES.amount_clustering(
    buildClaim({
      diagnosis_code: "Z51.11",
      procedure_codes: ["P-7001"],
      submitted_amount: 48990
    }),
    buildSnapshot({
      anchorProcedureCode: "P-7001"
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, true);
});

test("amount clustering ignores amounts below suspicious band", () => {
  const evaluation = RULE_STRATEGIES.amount_clustering(
    buildClaim({
      diagnosis_code: "Z51.11",
      procedure_codes: ["P-7001"],
      submitted_amount: 47000
    }),
    buildSnapshot({
      anchorProcedureCode: "P-7001"
    }),
    DEFAULT_RULE_CONFIG
  );

  assert.equal(evaluation.triggered, false);
});

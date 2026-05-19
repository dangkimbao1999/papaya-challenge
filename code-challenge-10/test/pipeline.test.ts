import assert from "node:assert/strict";
import test from "node:test";

import { RULE_CONFIG } from "../src/config/ruleConfig.ts";
import { ScoringEngine } from "../src/core/ScoringEngine.ts";
import { ClaimFactory } from "../src/producer/claimFactory.ts";
import { computeMetrics } from "../src/reporting/metrics.ts";
import { StateStore } from "../src/state/StateStore.ts";
import type { Claim } from "../src/types/domain.ts";
import type { PlannedClaim } from "../src/types/planning.ts";

function buildClaim(overrides: Partial<Claim> = {}): Claim {
  return {
    claim_id: "CLM-PIPE-001",
    member_id: "MBR-1000",
    provider_id: "PRV-010",
    provider_name: "Provider 10",
    claim_date: "2024-10-01",
    claim_type: "OUTPATIENT",
    diagnosis_code: "I10",
    procedure_codes: ["P-1002"],
    submitted_amount: 3200,
    is_weekend: false,
    ...overrides
  };
}

test("scoring engine evaluates against existing state before updating cache", () => {
  const stateStore = new StateStore();
  const engine = new ScoringEngine({ stateStore });

  const original = buildClaim({ claim_id: "CLM-ORIGINAL" });
  const duplicate = buildClaim({ claim_id: "CLM-DUPLICATE" });

  const firstResult = engine.processClaim(original);
  const secondResult = engine.processClaim(duplicate);

  assert.equal(firstResult.is_flagged, false);
  assert.equal(secondResult.is_flagged, true);
  assert.ok(secondResult.flags.some((flag) => flag.rule_id === "duplicate_claim"));
});

test("claim factory produces exactly 2000 claims with expected fraud quotas", () => {
  const factory = new ClaimFactory({ seed: 42, totalClaims: 2000 });
  const plan = factory.getPlan();
  const summary = factory.getSummary();

  assert.equal(plan.length, 2000);
  assert.equal(summary.totalFraudClaims, 200);
  assert.equal(summary.totalLegitimateClaims, 1800);
  assert.deepEqual(summary.fraudBreakdown, {
    duplicate_claim: 30,
    rapid_resubmission: 30,
    upcoding: 30,
    unbundling: 25,
    phantom_billing: 25,
    weekend_anomaly: 20,
    diagnosis_procedure_mismatch: 20,
    amount_clustering: 20
  });
});

test("claim factory yields unique claim ids and bounded dates", () => {
  const factory = new ClaimFactory({ seed: 42, totalClaims: 2000 });
  const plan = factory.getPlan();
  const claimIds = new Set(plan.map((claim) => claim.claim_id));
  const outOfRange = plan.filter((claim) => claim.claim_date < "2024-01-01" || claim.claim_date > "2024-12-31");

  assert.equal(claimIds.size, 2000);
  assert.equal(outOfRange.length, 0);
});

test("computeMetrics returns perfect recall when all fraud claims are flagged", () => {
  const dataset: PlannedClaim[] = [
    {
      ...buildClaim({ claim_id: "CLM-A" }),
      groundTruth: { isFraud: true, primaryRule: "duplicate_claim", triggeredRules: ["duplicate_claim"], scenarioId: "a" }
    },
    {
      ...buildClaim({ claim_id: "CLM-B" }),
      groundTruth: { isFraud: false, primaryRule: "legitimate", triggeredRules: [], scenarioId: "b" }
    }
  ];

  const metrics = computeMetrics(
    dataset,
    [
      { claim_id: "CLM-A", is_flagged: true, risk_score: RULE_CONFIG.duplicate_claim.weight, processed_at: "2024-01-01T00:00:00.000Z", flags: [] },
      { claim_id: "CLM-B", is_flagged: false, risk_score: 0, processed_at: "2024-01-01T00:00:01.000Z", flags: [] }
    ],
    {
      totalClaims: 2,
      totalFraudClaims: 1,
      totalLegitimateClaims: 1,
      uniqueMembers: 2,
      uniqueProviders: 1,
      fraudBreakdown: {
        duplicate_claim: 1,
        rapid_resubmission: 0,
        upcoding: 0,
        unbundling: 0,
        phantom_billing: 0,
        weekend_anomaly: 0,
        diagnosis_procedure_mismatch: 0,
        amount_clustering: 0
      }
    }
  );

  assert.equal(metrics.recall, 1);
  assert.equal(metrics.falsePositiveRate, 0);
});

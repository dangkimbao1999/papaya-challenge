import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Claim, ScoringResult } from "../types/domain.ts";
import type { DatasetSummary, PlannedClaim } from "../types/planning.ts";
import type { MetricsReport } from "./metrics.ts";

function escapeCsv(value: string | number | boolean): string {
  const stringValue = String(value);
  if (stringValue.includes(",") || stringValue.includes("\"") || stringValue.includes("\n")) {
    return `"${stringValue.replaceAll("\"", "\"\"")}"`;
  }

  return stringValue;
}

function toClaimsCsv(claims: Claim[]): string {
  const header = [
    "claim_id",
    "member_id",
    "provider_id",
    "provider_name",
    "claim_date",
    "claim_type",
    "diagnosis_code",
    "procedure_codes",
    "submitted_amount",
    "is_weekend"
  ];
  const rows = claims.map((claim) =>
    [
      claim.claim_id,
      claim.member_id,
      claim.provider_id,
      claim.provider_name,
      claim.claim_date,
      claim.claim_type,
      claim.diagnosis_code,
      claim.procedure_codes.join("|"),
      claim.submitted_amount,
      claim.is_weekend
    ]
      .map(escapeCsv)
      .join(",")
  );

  return [header.join(","), ...rows].join("\n");
}

function toScoredCsv(results: ScoringResult[]): string {
  const header = ["claim_id", "is_flagged", "risk_score", "processed_at", "rule_ids"];
  const rows = results.map((result) =>
    [
      result.claim_id,
      result.is_flagged,
      result.risk_score,
      result.processed_at,
      result.flags.map((flag) => flag.rule_id).join("|")
    ]
      .map(escapeCsv)
      .join(",")
  );

  return [header.join(","), ...rows].join("\n");
}

function toGroundTruthMarkdown(summary: DatasetSummary, metrics: MetricsReport): string {
  return [
    "# Fraud Scoring Metrics",
    "",
    `- Total claims: ${summary.totalClaims}`,
    `- Fraud claims: ${summary.totalFraudClaims}`,
    `- Legitimate claims: ${summary.totalLegitimateClaims}`,
    `- Unique members: ${summary.uniqueMembers}`,
    `- Unique providers: ${summary.uniqueProviders}`,
    "",
    "## Fraud breakdown",
    ...Object.entries(summary.fraudBreakdown).map(([ruleId, count]) => `- ${ruleId}: ${count}`),
    "",
    "## Model metrics",
    `- Precision: ${metrics.precision}`,
    `- Recall: ${metrics.recall}`,
    `- False positive rate: ${metrics.falsePositiveRate}`,
    `- Flagged claims: ${metrics.flaggedClaims}`,
    `- Average risk score: ${metrics.averageRiskScore}`,
    `- Average flagged risk score: ${metrics.averageFlaggedRiskScore}`,
    "",
    "## Target check",
    `- Recall target met (>= ${metrics.targets.minimumRecall}): ${metrics.targets.recallMet}`,
    `- False positive rate target met (<= ${metrics.targets.maximumFalsePositiveRate}): ${metrics.targets.falsePositiveRateMet}`,
    "",
    "## Confusion matrix",
    `- TP: ${metrics.confusionMatrix.truePositives}`,
    `- FP: ${metrics.confusionMatrix.falsePositives}`,
    `- TN: ${metrics.confusionMatrix.trueNegatives}`,
    `- FN: ${metrics.confusionMatrix.falseNegatives}`
  ].join("\n");
}

export async function writeArtifacts({
  outputDir,
  dataset,
  scoredResults,
  metrics
}: {
  outputDir: string;
  dataset: PlannedClaim[];
  scoredResults: ScoringResult[];
  metrics: MetricsReport;
}): Promise<void> {
  await mkdir(outputDir, { recursive: true });

  const publicClaims = dataset.map(({ groundTruth: _groundTruth, ...claim }) => claim);
  const groundTruth = dataset.map((claim) => ({
    claim_id: claim.claim_id,
    is_fraud: claim.groundTruth.isFraud,
    primary_rule: claim.groundTruth.primaryRule,
    triggered_rules: claim.groundTruth.triggeredRules,
    scenario_id: claim.groundTruth.scenarioId
  }));

  await Promise.all([
    writeFile(path.join(outputDir, "dataset.json"), `${JSON.stringify(publicClaims, null, 2)}\n`, "utf8"),
    writeFile(path.join(outputDir, "dataset.csv"), `${toClaimsCsv(publicClaims)}\n`, "utf8"),
    writeFile(path.join(outputDir, "ground-truth.json"), `${JSON.stringify(groundTruth, null, 2)}\n`, "utf8"),
    writeFile(path.join(outputDir, "scored-claims.json"), `${JSON.stringify(scoredResults, null, 2)}\n`, "utf8"),
    writeFile(path.join(outputDir, "scored-claims.csv"), `${toScoredCsv(scoredResults)}\n`, "utf8"),
    writeFile(path.join(outputDir, "metrics.json"), `${JSON.stringify(metrics, null, 2)}\n`, "utf8"),
    writeFile(path.join(outputDir, "metrics-report.md"), `${toGroundTruthMarkdown(metrics.datasetSummary, metrics)}\n`, "utf8")
  ]);
}

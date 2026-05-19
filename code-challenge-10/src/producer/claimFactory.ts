import {
  AUTO_APPROVAL_THRESHOLD,
  BUNDLE_DEFINITIONS,
  DIAGNOSIS_PROCEDURE_MAP,
  MEMBERS,
  PROCEDURE_CATALOG,
  PROVIDERS
} from "../config/referenceData.ts";
import type { Claim, ProviderRecord } from "../types/domain.ts";
import type { DatasetSummary, PlannedClaim } from "../types/planning.ts";
import type { RuleId } from "../types/rules.ts";
import { addDays, differenceInDays, isWeekend, toDateKey } from "../utils/date.ts";
import { createSeededRandom, pickOne, randomInt, randomNumber } from "../utils/random.ts";

interface ClaimFactoryOptions {
  seed?: number;
  totalClaims?: number;
}

interface ClaimBlueprint {
  memberId: string;
  providerId: string;
  claimDate: string;
  diagnosisCode: string;
  procedureCodes: string[];
  submittedAmount: number;
  groundTruth: PlannedClaim["groundTruth"];
  sortOrder: number;
}

interface ClaimTemplate {
  diagnosisCode: string;
  procedureCodes: string[];
}

const FRAUD_TARGETS: Record<RuleId, number> = {
  duplicate_claim: 30,
  rapid_resubmission: 30,
  upcoding: 30,
  unbundling: 25,
  phantom_billing: 25,
  weekend_anomaly: 20,
  diagnosis_procedure_mismatch: 20,
  amount_clustering: 20
};

const TOTAL_FRAUD_CLAIMS = Object.values(FRAUD_TARGETS).reduce((sum, count) => sum + count, 0);
const TOTAL_LEGITIMATE_CLAIMS = 1800;
const DUPLICATE_BASE_COUNT = FRAUD_TARGETS.duplicate_claim;
const RAPID_BASE_COUNT = FRAUD_TARGETS.rapid_resubmission;
const PHANTOM_FILLER_COUNT = 30;
const GENERAL_LEGITIMATE_COUNT = TOTAL_LEGITIMATE_CLAIMS - DUPLICATE_BASE_COUNT - RAPID_BASE_COUNT - PHANTOM_FILLER_COUNT;

const LOW_WEEKEND_PROVIDERS = PROVIDERS.filter((provider) => provider.lowWeekendVolume).map((provider) => provider.provider_id);
const REGULAR_PROVIDERS = PROVIDERS.filter((provider) => !provider.lowWeekendVolume).map((provider) => provider.provider_id);

const STANDARD_TEMPLATES: ClaimTemplate[] = [
  { diagnosisCode: "Z00.00", procedureCodes: ["P-1001"] },
  { diagnosisCode: "I10", procedureCodes: ["P-1002"] },
  { diagnosisCode: "J18.9", procedureCodes: ["P-4002"] },
  { diagnosisCode: "E11.9", procedureCodes: ["P-4001"] },
  { diagnosisCode: "M54.50", procedureCodes: ["P-1003"] },
  { diagnosisCode: "K02.9", procedureCodes: ["P-3001"] },
  { diagnosisCode: "R07.9", procedureCodes: ["P-1002"] },
  { diagnosisCode: "K35.80", procedureCodes: ["P-2001"] },
  { diagnosisCode: "K80.20", procedureCodes: ["P-2003"] },
  { diagnosisCode: "M25.56", procedureCodes: ["P-2002"] },
  { diagnosisCode: "Z51.11", procedureCodes: ["P-7001"] }
];

const NON_SURGICAL_TEMPLATES = STANDARD_TEMPLATES.filter((template) => {
  const anchorCode = template.procedureCodes[0] ?? "";
  return !PROCEDURE_CATALOG[anchorCode]?.surgical;
});

const UPCODING_TEMPLATES: ClaimTemplate[] = [
  { diagnosisCode: "I10", procedureCodes: ["P-1002"] },
  { diagnosisCode: "K35.80", procedureCodes: ["P-2001"] },
  { diagnosisCode: "K80.20", procedureCodes: ["P-2003"] },
  { diagnosisCode: "M25.56", procedureCodes: ["P-2002"] },
  { diagnosisCode: "Z51.11", procedureCodes: ["P-7001"] }
];

const UNBUNDLING_TEMPLATES: Array<ClaimTemplate & { bundleCode: string }> = [
  { diagnosisCode: "Z00.00", procedureCodes: [...(BUNDLE_DEFINITIONS["B-5001"] ?? [])], bundleCode: "B-5001" },
  { diagnosisCode: "E11.9", procedureCodes: [...(BUNDLE_DEFINITIONS["B-5002"] ?? [])], bundleCode: "B-5002" },
  { diagnosisCode: "R07.9", procedureCodes: [...(BUNDLE_DEFINITIONS["B-5003"] ?? [])], bundleCode: "B-5003" },
  { diagnosisCode: "K02.9", procedureCodes: [...(BUNDLE_DEFINITIONS["B-5004"] ?? [])], bundleCode: "B-5004" },
  { diagnosisCode: "J18.9", procedureCodes: [...(BUNDLE_DEFINITIONS["B-5005"] ?? [])], bundleCode: "B-5005" }
];

function createProviderLookup(): Map<string, ProviderRecord> {
  return new Map(PROVIDERS.map((provider) => [provider.provider_id, provider]));
}

function getDuplicateKey(memberId: string, providerId: string, claimDate: string, diagnosisCode: string): string {
  return `${memberId}|${providerId}|${toDateKey(claimDate)}|${diagnosisCode}`;
}

function getMemberDiagnosisKey(memberId: string, diagnosisCode: string): string {
  return `${memberId}|${diagnosisCode}`;
}

function getProviderDayKey(providerId: string, claimDate: string): string {
  return `${providerId}|${toDateKey(claimDate)}`;
}

function calculateLegitimateAmount(procedureCodes: string[], random: () => number): number {
  const anchorCode = procedureCodes[0] ?? "";
  const metadata = PROCEDURE_CATALOG[anchorCode];
  if (!metadata) {
    return 1000;
  }

  const deviation = randomNumber(-0.35, 0.35, random);
  let amount = Math.round((metadata.meanAmount + metadata.stdDev * deviation) / 10) * 10;

  if (amount >= 47500 && amount <= 49999) {
    amount = 46200;
  }

  return amount;
}

function calculateBundleAmount(bundleCode: string, random: () => number): number {
  const metadata = PROCEDURE_CATALOG[bundleCode];
  if (!metadata) {
    return 5000;
  }

  return Math.round((metadata.meanAmount + metadata.stdDev * randomNumber(-0.2, 0.2, random)) / 10) * 10;
}

function calculateUpcodedAmount(procedureCode: string, random: () => number): number {
  const metadata = PROCEDURE_CATALOG[procedureCode];
  if (!metadata) {
    return 10000;
  }

  const sigmaMultiplier = randomNumber(3.1, 4.1, random);
  return Math.round((metadata.meanAmount + metadata.stdDev * sigmaMultiplier) / 10) * 10;
}

function getWeekendDates(startDate: string, count: number): string[] {
  const dates: string[] = [];
  let cursor = startDate;

  while (dates.length < count) {
    if (isWeekend(cursor)) {
      dates.push(cursor);
    }

    cursor = addDays(cursor, 1);
  }

  return dates;
}

function getWeekendSafeProviderPool(claimDate: string, providerPool: string[]): string[] {
  return isWeekend(claimDate) ? REGULAR_PROVIDERS : providerPool;
}

export class ClaimFactory {
  private readonly random: () => number;
  private readonly providerLookup = createProviderLookup();
  private readonly totalClaims: number;
  private readonly plan: PlannedClaim[];
  private readonly summary: DatasetSummary;

  private nextClaimIndex = 0;
  private claimIdCounter = 0;
  private insertionCounter = 0;
  private memberCursor = 0;
  private providerCursor = 0;
  private templateCursor = 0;

  private readonly duplicateKeyRegistry = new Set<string>();
  private readonly memberDiagnosisLastDate = new Map<string, string>();
  private readonly providerDayLoad = new Map<string, number>();
  private readonly blueprints: ClaimBlueprint[] = [];

  constructor({ seed = 42, totalClaims = 2000 }: ClaimFactoryOptions = {}) {
    this.random = createSeededRandom(seed);
    this.totalClaims = totalClaims;
    this.plan = this.buildPlan();
    this.summary = this.buildSummary();
  }

  nextClaim(): PlannedClaim {
    const claim = this.plan[this.nextClaimIndex];
    if (!claim) {
      throw new Error(`No more planned claims available; attempted to read past ${this.plan.length} records`);
    }

    this.nextClaimIndex += 1;
    return claim;
  }

  getPlan(): PlannedClaim[] {
    return [...this.plan];
  }

  getSummary(): DatasetSummary {
    return this.summary;
  }

  private buildPlan(): PlannedClaim[] {
    if (this.totalClaims !== 2000) {
      throw new Error(`This challenge planner is calibrated for exactly 2000 claims; received ${this.totalClaims}`);
    }

    this.addGeneralLegitimateClaims();
    this.addDuplicateScenarios();
    this.addRapidResubmissionScenarios();
    this.addUpcodingScenarios();
    this.addUnbundlingScenarios();
    this.addWeekendAnomalyScenarios();
    this.addMismatchScenarios();
    this.addAmountClusteringScenarios();
    this.addPhantomBillingScenario();

    const plan = this.finalizeBlueprints();
    this.validatePlan(plan);
    return plan;
  }

  private addGeneralLegitimateClaims(): void {
    for (let index = 0; index < GENERAL_LEGITIMATE_COUNT; index += 1) {
      const earlyLowWeekendBaseline = index < 120;
      const forceHighCostBaseline = index >= 120 && index < 160;
      const baseDate = earlyLowWeekendBaseline
        ? this.getNthWeekdayDate(index)
        : addDays("2024-01-20", Math.floor((index - 120) / 6));
      const template = earlyLowWeekendBaseline
        ? this.pickTemplate(NON_SURGICAL_TEMPLATES)
        : forceHighCostBaseline
          ? { diagnosisCode: "Z51.11", procedureCodes: ["P-7001"] }
          : this.pickTemplate(isWeekend(baseDate) ? NON_SURGICAL_TEMPLATES : STANDARD_TEMPLATES);
      const providerPool = earlyLowWeekendBaseline
        ? LOW_WEEKEND_PROVIDERS
        : isWeekend(baseDate)
          ? REGULAR_PROVIDERS
          : PROVIDERS.map((provider) => provider.provider_id);
      const providerId = this.chooseProvider(baseDate, providerPool, 4);
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, baseDate);
      const submittedAmount = calculateLegitimateAmount(template.procedureCodes, this.random);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate: baseDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount,
        groundTruth: {
          isFraud: false,
          primaryRule: "legitimate",
          triggeredRules: [],
          scenarioId: `legit-general-${index + 1}`
        }
      });
    }
  }

  private addDuplicateScenarios(): void {
    for (let index = 0; index < FRAUD_TARGETS.duplicate_claim; index += 1) {
      const claimDate = addDays("2024-11-01", Math.floor(index / 2));
      const template = this.pickTemplate(STANDARD_TEMPLATES);
      const providerId = this.chooseProvider(
        claimDate,
        getWeekendSafeProviderPool(claimDate, PROVIDERS.map((provider) => provider.provider_id)),
        4
      );
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);
      const submittedAmount = calculateLegitimateAmount(template.procedureCodes, this.random);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount,
        groundTruth: {
          isFraud: false,
          primaryRule: "legitimate",
          triggeredRules: [],
          scenarioId: `duplicate-base-${index + 1}`
        }
      });

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount,
        groundTruth: {
          isFraud: true,
          primaryRule: "duplicate_claim",
          triggeredRules: ["duplicate_claim", "rapid_resubmission"],
          scenarioId: `duplicate-fraud-${index + 1}`
        }
      });
    }
  }

  private addRapidResubmissionScenarios(): void {
    for (let index = 0; index < RAPID_BASE_COUNT; index += 1) {
      const baseDate = addDays("2024-11-05", index);
      const fraudDate = addDays(baseDate, 1);
      const template = this.pickTemplate(NON_SURGICAL_TEMPLATES);
      const providerId = this.chooseProvider(baseDate, getWeekendSafeProviderPool(baseDate, REGULAR_PROVIDERS), 4);
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, baseDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate: baseDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateLegitimateAmount(template.procedureCodes, this.random),
        groundTruth: {
          isFraud: false,
          primaryRule: "legitimate",
          triggeredRules: [],
          scenarioId: `rapid-base-${index + 1}`
        }
      });

      this.addBlueprint({
        memberId,
        providerId: this.chooseProvider(fraudDate, getWeekendSafeProviderPool(fraudDate, REGULAR_PROVIDERS), 4),
        claimDate: fraudDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateLegitimateAmount(template.procedureCodes, this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "rapid_resubmission",
          triggeredRules: ["rapid_resubmission"],
          scenarioId: `rapid-fraud-${index + 1}`
        }
      });
    }
  }

  private addUpcodingScenarios(): void {
    for (let index = 0; index < FRAUD_TARGETS.upcoding; index += 1) {
      const claimDate = addDays("2024-12-01", index % 15);
      const template = UPCODING_TEMPLATES[index % UPCODING_TEMPLATES.length] ?? UPCODING_TEMPLATES[0];
      const providerId = this.chooseProvider(
        claimDate,
        getWeekendSafeProviderPool(claimDate, PROVIDERS.map((provider) => provider.provider_id)),
        4
      );
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);
      const procedureCode = template.procedureCodes[0] ?? "P-1002";

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateUpcodedAmount(procedureCode, this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "upcoding",
          triggeredRules: ["upcoding"],
          scenarioId: `upcoding-fraud-${index + 1}`
        }
      });
    }
  }

  private addUnbundlingScenarios(): void {
    for (let index = 0; index < FRAUD_TARGETS.unbundling; index += 1) {
      const claimDate = addDays("2024-12-03", Math.floor(index / 2));
      const template = UNBUNDLING_TEMPLATES[index % UNBUNDLING_TEMPLATES.length] ?? UNBUNDLING_TEMPLATES[0];
      const providerId = this.chooseProvider(claimDate, getWeekendSafeProviderPool(claimDate, REGULAR_PROVIDERS), 4);
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateBundleAmount(template.bundleCode, this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "unbundling",
          triggeredRules: ["unbundling"],
          scenarioId: `unbundling-fraud-${index + 1}`
        }
      });
    }
  }

  private addWeekendAnomalyScenarios(): void {
    const weekendDates = getWeekendDates("2024-10-26", FRAUD_TARGETS.weekend_anomaly);
    const surgicalTemplates: ClaimTemplate[] = [
      { diagnosisCode: "K35.80", procedureCodes: ["P-2001"] },
      { diagnosisCode: "M25.56", procedureCodes: ["P-2002"] },
      { diagnosisCode: "K80.20", procedureCodes: ["P-2003"] },
      { diagnosisCode: "K02.9", procedureCodes: ["P-3003"] }
    ];

    for (let index = 0; index < FRAUD_TARGETS.weekend_anomaly; index += 1) {
      const claimDate = weekendDates[index] ?? "2024-12-07";
      const template = surgicalTemplates[index % surgicalTemplates.length] ?? surgicalTemplates[0];
      const providerId = LOW_WEEKEND_PROVIDERS[index % LOW_WEEKEND_PROVIDERS.length] ?? LOW_WEEKEND_PROVIDERS[0];
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateLegitimateAmount(template.procedureCodes, this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "weekend_anomaly",
          triggeredRules: ["weekend_anomaly"],
          scenarioId: `weekend-fraud-${index + 1}`
        }
      });
    }
  }

  private addMismatchScenarios(): void {
    for (let index = 0; index < FRAUD_TARGETS.diagnosis_procedure_mismatch; index += 1) {
      const claimDate = addDays("2024-12-06", Math.floor(index / 2));
      const providerId = this.chooseProvider(
        claimDate,
        getWeekendSafeProviderPool(claimDate, PROVIDERS.map((provider) => provider.provider_id)),
        4
      );
      const memberId = this.chooseSafeMember("I10", providerId, claimDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: "I10",
        procedureCodes: ["P-3002"],
        submittedAmount: calculateLegitimateAmount(["P-3002"], this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "diagnosis_procedure_mismatch",
          triggeredRules: ["diagnosis_procedure_mismatch"],
          scenarioId: `mismatch-fraud-${index + 1}`
        }
      });
    }
  }

  private addAmountClusteringScenarios(): void {
    for (let index = 0; index < FRAUD_TARGETS.amount_clustering; index += 1) {
      const claimDate = addDays("2024-12-08", index % 12);
      const providerId = this.chooseProvider(claimDate, getWeekendSafeProviderPool(claimDate, REGULAR_PROVIDERS), 4);
      const memberId = this.chooseSafeMember("Z51.11", providerId, claimDate);
      const submittedAmount = Math.round(randomInt(47500, AUTO_APPROVAL_THRESHOLD - 1, this.random) / 10) * 10;

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: "Z51.11",
        procedureCodes: ["P-7001"],
        submittedAmount,
        groundTruth: {
          isFraud: true,
          primaryRule: "amount_clustering",
          triggeredRules: ["amount_clustering"],
          scenarioId: `clustering-fraud-${index + 1}`
        }
      });
    }
  }

  private addPhantomBillingScenario(): void {
    const providerId = "PRV-050";
    const claimDate = "2024-12-20";

    for (let index = 0; index < PHANTOM_FILLER_COUNT; index += 1) {
      const template = this.pickTemplate(NON_SURGICAL_TEMPLATES);
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateLegitimateAmount(template.procedureCodes, this.random),
        groundTruth: {
          isFraud: false,
          primaryRule: "legitimate",
          triggeredRules: [],
          scenarioId: `phantom-base-${index + 1}`
        }
      });
    }

    for (let index = 0; index < FRAUD_TARGETS.phantom_billing; index += 1) {
      const template = this.pickTemplate(NON_SURGICAL_TEMPLATES);
      const memberId = this.chooseSafeMember(template.diagnosisCode, providerId, claimDate);

      this.addBlueprint({
        memberId,
        providerId,
        claimDate,
        diagnosisCode: template.diagnosisCode,
        procedureCodes: template.procedureCodes,
        submittedAmount: calculateLegitimateAmount(template.procedureCodes, this.random),
        groundTruth: {
          isFraud: true,
          primaryRule: "phantom_billing",
          triggeredRules: ["phantom_billing"],
          scenarioId: `phantom-fraud-${index + 1}`
        }
      });
    }
  }

  private addBlueprint({
    memberId,
    providerId,
    claimDate,
    diagnosisCode,
    procedureCodes,
    submittedAmount,
    groundTruth
  }: Omit<ClaimBlueprint, "sortOrder">): void {
    const blueprint: ClaimBlueprint = {
      memberId,
      providerId,
      claimDate,
      diagnosisCode,
      procedureCodes: [...procedureCodes],
      submittedAmount,
      groundTruth,
      sortOrder: this.insertionCounter++
    };

    this.blueprints.push(blueprint);
    this.registerPlannerState(blueprint);
  }

  private finalizeBlueprints(): PlannedClaim[] {
    return [...this.blueprints]
      .sort((left, right) => {
        if (left.claimDate !== right.claimDate) {
          return left.claimDate.localeCompare(right.claimDate);
        }

        return left.sortOrder - right.sortOrder;
      })
      .map((blueprint) => this.materializeClaim(blueprint));
  }

  private materializeClaim(blueprint: ClaimBlueprint): PlannedClaim {
    const provider = this.providerLookup.get(blueprint.providerId);
    const claimId = `CLM-${String(++this.claimIdCounter).padStart(6, "0")}`;
    const anchorProcedure = PROCEDURE_CATALOG[blueprint.procedureCodes[0] ?? ""];

    return {
      claim_id: claimId,
      member_id: blueprint.memberId,
      provider_id: blueprint.providerId,
      provider_name: provider?.provider_name ?? blueprint.providerId,
      claim_date: blueprint.claimDate,
      claim_type: anchorProcedure?.claimType ?? "OUTPATIENT",
      diagnosis_code: blueprint.diagnosisCode,
      procedure_codes: [...blueprint.procedureCodes],
      submitted_amount: blueprint.submittedAmount,
      is_weekend: isWeekend(blueprint.claimDate),
      groundTruth: blueprint.groundTruth
    };
  }

  private registerPlannerState(blueprint: ClaimBlueprint): void {
    const duplicateKey = getDuplicateKey(blueprint.memberId, blueprint.providerId, blueprint.claimDate, blueprint.diagnosisCode);
    const memberDiagnosisKey = getMemberDiagnosisKey(blueprint.memberId, blueprint.diagnosisCode);
    const providerDayKey = getProviderDayKey(blueprint.providerId, blueprint.claimDate);
    const currentLastDate = this.memberDiagnosisLastDate.get(memberDiagnosisKey);

    this.duplicateKeyRegistry.add(duplicateKey);
    if (!currentLastDate || blueprint.claimDate >= currentLastDate) {
      this.memberDiagnosisLastDate.set(memberDiagnosisKey, blueprint.claimDate);
    }
    this.providerDayLoad.set(providerDayKey, (this.providerDayLoad.get(providerDayKey) ?? 0) + 1);
  }

  private chooseSafeMember(diagnosisCode: string, providerId: string, claimDate: string): string {
    for (let attempt = 0; attempt < MEMBERS.length; attempt += 1) {
      const member = MEMBERS[(this.memberCursor + attempt) % MEMBERS.length] ?? MEMBERS[0];
      const duplicateKey = getDuplicateKey(member, providerId, claimDate, diagnosisCode);
      const memberDiagnosisKey = getMemberDiagnosisKey(member, diagnosisCode);
      const lastDate = this.memberDiagnosisLastDate.get(memberDiagnosisKey);
      const daysApart = lastDate ? differenceInDays(claimDate, lastDate) : Number.POSITIVE_INFINITY;

      if (!this.duplicateKeyRegistry.has(duplicateKey) && (!lastDate || daysApart > 7)) {
        this.memberCursor = (this.memberCursor + attempt + 1) % MEMBERS.length;
        return member;
      }
    }

    throw new Error(`Unable to find safe member for diagnosis ${diagnosisCode} on ${claimDate}`);
  }

  private chooseProvider(claimDate: string, providerPool: string[], maxLoad: number): string {
    for (let attempt = 0; attempt < providerPool.length; attempt += 1) {
      const providerId = providerPool[(this.providerCursor + attempt) % providerPool.length] ?? providerPool[0];
      const providerDayKey = getProviderDayKey(providerId, claimDate);
      const load = this.providerDayLoad.get(providerDayKey) ?? 0;

      if (load < maxLoad) {
        this.providerCursor = (this.providerCursor + attempt + 1) % providerPool.length;
        return providerId;
      }
    }

    return providerPool[0] ?? "PRV-001";
  }

  private pickTemplate(pool: ClaimTemplate[]): ClaimTemplate {
    const template = pool[this.templateCursor % pool.length] ?? pool[0];
    this.templateCursor += 1;
    return {
      diagnosisCode: template.diagnosisCode,
      procedureCodes: [...template.procedureCodes]
    };
  }

  private getNthWeekdayDate(index: number): string {
    let date = "2024-01-01";
    let remaining = index;

    while (remaining > 0) {
      date = addDays(date, 1);
      if (!isWeekend(date)) {
        remaining -= 1;
      }
    }

    while (isWeekend(date)) {
      date = addDays(date, 1);
    }

    return date;
  }

  private validatePlan(plan: PlannedClaim[]): void {
    if (plan.length !== this.totalClaims) {
      throw new Error(`Expected ${this.totalClaims} planned claims, but generated ${plan.length}`);
    }

    const claimIds = new Set(plan.map((claim) => claim.claim_id));
    if (claimIds.size !== plan.length) {
      throw new Error("Generated non-unique claim identifiers");
    }

    const fraudBreakdown = this.countFraudBreakdown(plan);
    for (const [ruleId, expectedCount] of Object.entries(FRAUD_TARGETS)) {
      const actualCount = fraudBreakdown[ruleId as RuleId];
      if (actualCount !== expectedCount) {
        throw new Error(`Expected ${expectedCount} fraud claims for ${ruleId}, but generated ${actualCount}`);
      }
    }

    const totalFraudClaims = plan.filter((claim) => claim.groundTruth.isFraud).length;
    if (totalFraudClaims !== TOTAL_FRAUD_CLAIMS) {
      throw new Error(`Expected ${TOTAL_FRAUD_CLAIMS} fraudulent claims, but generated ${totalFraudClaims}`);
    }
  }

  private buildSummary(): DatasetSummary {
    return {
      totalClaims: this.plan.length,
      totalFraudClaims: this.plan.filter((claim) => claim.groundTruth.isFraud).length,
      totalLegitimateClaims: this.plan.filter((claim) => !claim.groundTruth.isFraud).length,
      uniqueMembers: new Set(this.plan.map((claim) => claim.member_id)).size,
      uniqueProviders: new Set(this.plan.map((claim) => claim.provider_id)).size,
      fraudBreakdown: this.countFraudBreakdown(this.plan)
    };
  }

  private countFraudBreakdown(plan: PlannedClaim[]): Record<RuleId, number> {
    return plan.reduce<Record<RuleId, number>>(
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
    );
  }
}

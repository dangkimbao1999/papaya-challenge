import { RULE_CONFIG } from "../config/ruleConfig.ts";
import { RULE_STRATEGIES } from "../rules/strategies.ts";
import type { Claim, ScoringResult } from "../types/domain.ts";
import type { RuleConfigRecord, StrategyMap } from "../types/rules.ts";
import { StateStore } from "../state/StateStore.ts";

interface ScoringEngineOptions {
  stateStore: StateStore;
  ruleConfig?: RuleConfigRecord;
  strategyMap?: StrategyMap;
  onResult?: ((payload: { claim: Claim; result: ScoringResult }) => Promise<void> | void) | null;
}

export class ScoringEngine {
  private readonly stateStore: StateStore;
  private readonly ruleConfig: RuleConfigRecord;
  private readonly strategyMap: StrategyMap;
  private readonly onResult: ((payload: { claim: Claim; result: ScoringResult }) => Promise<void> | void) | null;

  constructor({ stateStore, ruleConfig = RULE_CONFIG, strategyMap = RULE_STRATEGIES, onResult = null }: ScoringEngineOptions) {
    this.stateStore = stateStore;
    this.ruleConfig = ruleConfig;
    this.strategyMap = strategyMap;
    this.onResult = onResult;
  }

  attach(queue: { subscribe: (consumer: (claim: Claim) => Promise<void>) => void }): void {
    queue.subscribe(async (claim) => {
      const result = this.processClaim(claim);

      if (this.onResult) {
        await this.onResult({ claim, result });
      }
    });
  }

  processClaim(claim: Claim): ScoringResult {
    const cacheState = this.stateStore.getSnapshotForClaim(claim);
    const flags: ScoringResult["flags"] = [];
    let riskScore = 0;

    for (const [ruleId, config] of Object.entries(this.ruleConfig)) {
      const typedRuleId = ruleId as keyof RuleConfigRecord;
      const strategy = this.strategyMap[typedRuleId];
      if (!strategy) {
        continue;
      }

      const evaluation = strategy(claim, cacheState, config);
      if (!evaluation.triggered) {
        continue;
      }

      riskScore += config.weight;
      flags.push({
        rule_id: typedRuleId,
        severity: config.severity,
        evidence: evaluation.evidence
      });
    }

    this.stateStore.updateWithClaim(claim);

    return {
      claim_id: claim.claim_id,
      is_flagged: flags.length > 0,
      risk_score: Math.min(100, riskScore),
      processed_at: new Date().toISOString(),
      flags
    };
  }
}

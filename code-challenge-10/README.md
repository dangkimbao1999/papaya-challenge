# AI Challenge 10: Streaming Fraud Scoring Engine

## Overview

This project implements the challenge as a real-time, dependency-light Node.js + TypeScript streaming system:

- `Producer`: deterministic claim dataset generator that emits 2,000 claims sequentially
- `Broker`: asynchronous in-memory FIFO queue
- `Consumer`: real-time fraud scoring engine with stateful caches and pure rule strategies

Each claim is evaluated against historical cache state first, then the state is updated after evaluation to avoid leakage.

## System Design
**Note:** I prioritized in-memory solution to keep it simple. If we do it in production, then we can use some other stack that's best support for the feature like Redis for cache, counters. Kafka for event broker. Apache flink for stateful stream processing engine for high-volume real-time fraud scoring, v.v ... 
### Design goals

The system is designed around four goals:

- process claims one by one in a streaming-style pipeline
- keep producer and consumer decoupled through an asynchronous in-memory broker
- preserve stateful historical context for fraud checks without using an external database
- keep rule evaluation pure and configurable so thresholds and scoring can change without rewriting orchestration logic

### High-level architecture

The runtime is split into five cooperating layers:

- `Claim planner / producer`: generates a deterministic 2,000-claim dataset and streams it sequentially
- `Ingestion queue / broker`: buffers claims asynchronously and decouples ingestion from scoring
- `State store / local Redis layer`: keeps rolling claim history in memory using `Map`
- `Scoring engine / consumer`: evaluates each claim against state and emits a result immediately
- `Recorder + artifact writer`: collects results, computes metrics, and writes submission files at the end

### Processing flow

For each incoming claim, the pipeline does the following:

1. `ClaimFactory` builds a deterministic claim plan with ground truth labels.
2. `DataGenerator` emits claims sequentially into `IngestionQueue`.
3. `ScoringEngine` pulls one claim at a time from the queue.
4. `StateStore.getSnapshotForClaim()` returns the historical context that existed before the current claim.
5. `RULE_STRATEGIES` evaluates all rules using `(currentClaim, cacheState, ruleConfig)`.
6. Triggered rules are accumulated into `flags[]`, and their `weight` values are summed into `risk_score`.
7. Only after scoring is complete, `StateStore.updateWithClaim()` mutates the cache with the current claim.
8. The result is emitted immediately as JSON, and also recorded for end-of-run ranking and metrics.

This separation is important because it prevents the current claim from contaminating the state used to judge itself.

### Component map

- [src/producer/claimFactory.ts](C:/Users/dangk/Documents/code-challenge-10/src/producer/claimFactory.ts): deterministic scenario planner and claim producer
- [src/producer/DataGenerator.ts](C:/Users/dangk/Documents/code-challenge-10/src/producer/DataGenerator.ts): async claim streamer
- [src/core/IngestionQueue.ts](C:/Users/dangk/Documents/code-challenge-10/src/core/IngestionQueue.ts): in-memory queue
- [src/state/StateStore.ts](C:/Users/dangk/Documents/code-challenge-10/src/state/StateStore.ts): rolling cache state with `Map` and `Set`-style indexing
- [src/rules/strategies.ts](C:/Users/dangk/Documents/code-challenge-10/src/rules/strategies.ts): pure rule strategies
- [src/core/ScoringEngine.ts](C:/Users/dangk/Documents/code-challenge-10/src/core/ScoringEngine.ts): per-record scoring lifecycle
- [src/reporting/](C:/Users/dangk/Documents/code-challenge-10/src/reporting): metrics computation, ranking, and artifact writing

### Queue and decoupling

The queue in [src/core/IngestionQueue.ts](C:/Users/dangk/Documents/code-challenge-10/src/core/IngestionQueue.ts) is a lightweight asynchronous FIFO broker built on top of `EventEmitter` and an internal array.

- the producer can enqueue independently of the consumer
- the consumer processes one claim at a time through a single drain loop
- the queue tracks producer completion and exposes `waitForIdle()` so the pipeline can finish cleanly

This is enough to simulate the operational shape of a streaming system without introducing Kafka, Redis, or an external message broker.

### Stateful cache layer

The cache layer in [src/state/StateStore.ts](C:/Users/dangk/Documents/code-challenge-10/src/state/StateStore.ts) acts like a zero-latency local Redis substitute for fraud context. It stores the minimum state needed for incremental detection:

- `duplicateIndex`: `Map<member|provider|date|diagnosis, claim_id[]>`
- `memberDiagnosisHistory`: `Map<member|diagnosis, history[]>`
- `providerDayCounts`: `Map<provider|date, number>`
- `providerWeekendStats`: `Map<provider, { totalClaims, weekendClaims }>`
- `procedureStats`: `Map<procedure, { count, mean, m2 }>`

This design makes all rules work off in-memory history rather than rescanning the full dataset for every claim.

### Rule engine design

Rules are split into two parts:

- configuration in [src/config/ruleConfig.ts](C:/Users/dangk/Documents/code-challenge-10/src/config/ruleConfig.ts)
- pure strategy functions in [src/rules/strategies.ts](C:/Users/dangk/Documents/code-challenge-10/src/rules/strategies.ts)

Each rule function receives:

- `currentClaim`
- `cacheState`
- `ruleConfig`

and returns:

- `triggered`
- `evidence`

This keeps orchestration generic and lets scoring logic evolve without changing queue or cache code.

### Scoring model

Each rule has:

- `thresholds`: decide whether the rule should trigger
- `weight`: how much the rule contributes to final risk score
- `severity`: descriptive importance included in the output payload

The scoring engine sums the `weight` of all triggered rules and caps the result at `100`. Because the output schema uses `flags[]`, a single claim can legitimately trigger multiple rules.

### Why this design fits the challenge

This design matches the challenge well because:

- it supports real-time per-record evaluation instead of batch-only scoring
- it preserves historical context needed for rules like duplicates, rapid re-submissions, and weekend anomalies
- it keeps rule logic explainable and evidence-driven
- it produces both immediate streaming output and final ranked submission artifacts
- it stays fast enough for the 2,000-claim workload without external infrastructure

## Fraud Semantics

- `duplicate_claim`: only the later duplicate claim is labeled fraudulent
- `rapid_resubmission`: only the later claim within the 7-day window is labeled fraudulent
- `phantom_billing`: only claims exceeding the 30-claim daily threshold are labeled fraudulent
- `upcoding`: evaluated only on single-procedure claims to avoid conflating it with bundled or multi-line billing patterns

## Dataset

The generator produces exactly:

- `2,000` claims total
- `1,800` legitimate claims
- `200` fraudulent claims

Fraud breakdown:

- `duplicate_claim`: 30
- `rapid_resubmission`: 30
- `upcoding`: 30
- `unbundling`: 25
- `phantom_billing`: 25
- `weekend_anomaly`: 20
- `diagnosis_procedure_mismatch`: 20
- `amount_clustering`: 20

## Metrics

Latest verified run:

- Precision: `0.9804`
- Recall: `1.0000`
- False positive rate: `0.0022`

This exceeds the challenge targets of recall `>= 0.70` and false positive rate `<= 0.20`.

## Outputs

Running the pipeline writes submission artifacts into [artifacts](C:/Users/dangk/Documents/code-challenge-10/artifacts):

- `dataset.json`
- `dataset.csv`
- `ground-truth.json`
- `scored-claims.json`
- `scored-claims.csv`
- `metrics.json`
- `metrics-report.md`

## Run

Run the streaming pipeline:

```powershell
node src/index.ts
```

Run the tests:

```powershell
node --test test/rules.test.ts test/pipeline.test.ts
```

If `typescript` and `@types/node` are installed, type-check and build scripts are already defined in [package.json](C:/Users/dangk/Documents/code-challenge-10/package.json).

## Debate
There are some unclear requirement that might affect the system design:
- In 1 claim, can you claim for many diagnosis ?(Let say they are relating with each other)   
- In generation phase, should we mix fraudulent pattern within a claim ?
- procedure_codes is string[], then submitted_amount is a single number, then is it the total amount for the whole claim ? If so then how can we calculate for Upcoding rule ?
- For unbundling, should we check it within a single claim only or across all claim within a time-frame ?

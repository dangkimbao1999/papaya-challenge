import { PIPELINE_CONFIG } from "./config/pipelineConfig.ts";
import { IngestionQueue } from "./core/IngestionQueue.ts";
import { ScoringEngine } from "./core/ScoringEngine.ts";
import { DataGenerator } from "./producer/DataGenerator.ts";
import { ClaimFactory } from "./producer/claimFactory.ts";
import { PipelineRunRecorder } from "./reporting/PipelineRunRecorder.ts";
import { StateStore } from "./state/StateStore.ts";
import type { PlannedClaim } from "./types/planning.ts";

async function main(): Promise<void> {
  const claimFactory = new ClaimFactory({ seed: PIPELINE_CONFIG.randomSeed, totalClaims: PIPELINE_CONFIG.totalClaims });
  const recorder = new PipelineRunRecorder(claimFactory.getPlan());
  const queue = new IngestionQueue<PlannedClaim>({ drainDelayMs: PIPELINE_CONFIG.queueDrainDelayMs });
  const stateStore = new StateStore();
  const scoringEngine = new ScoringEngine({
    stateStore,
    onResult: async ({ claim, result }) => {
      recorder.record(claim as PlannedClaim, result);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  });
  const dataGenerator = new DataGenerator({
    queue,
    claimFactory,
    intervalMs: PIPELINE_CONFIG.intervalMs
  });

  scoringEngine.attach(queue);

  await dataGenerator.start();
  await queue.waitForIdle();
  const metrics = await recorder.finalize(PIPELINE_CONFIG.artifactsDir);

  process.stderr.write(
    `Metrics: precision=${metrics.precision}, recall=${metrics.recall}, falsePositiveRate=${metrics.falsePositiveRate}\n`
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`Pipeline failed: ${message}\n`);
  process.exitCode = 1;
});

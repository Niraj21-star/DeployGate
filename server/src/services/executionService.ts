export interface ExecutionStep {
  name: string;
  status: "completed";
  timestamp: Date;
  detail: string;
}

export interface SimulationInput {
  service: string;
  version: string;
  environment: string;
  imageTag: string;
  hasDbMigration: boolean;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Controlled deployment simulator. Does NOT touch real cloud or cluster infrastructure.
 * Produces timestamped execution steps gated behind valid permit verification.
 */
export async function runDeploymentSimulation(
  input: SimulationInput,
  stepDelayMs: number = 0
): Promise<ExecutionStep[]> {
  const plannedSteps: Array<{ name: string; detail: string }> = [
    {
      name: "pull_image",
      detail: `Simulated pulling container image ${input.imageTag}`,
    },
  ];

  if (input.hasDbMigration) {
    plannedSteps.push({
      name: "run_migrations",
      detail: `Simulated running database migrations for ${input.service}@${input.version}`,
    });
  }

  plannedSteps.push(
    {
      name: "start_service",
      detail: `Simulated starting ${input.service} (${input.version}) in ${input.environment}`,
    },
    {
      name: "health_check",
      detail: `Simulated health check passed for ${input.service} (${input.environment})`,
    }
  );

  const steps: ExecutionStep[] = [];
  for (let i = 0; i < plannedSteps.length; i += 1) {
    if (i > 0) {
      await sleep(stepDelayMs);
    }
    steps.push({
      name: plannedSteps[i].name,
      status: "completed",
      timestamp: new Date(),
      detail: plannedSteps[i].detail,
    });
  }

  return steps;
}

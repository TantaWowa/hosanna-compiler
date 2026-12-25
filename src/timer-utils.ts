import { performance } from 'perf_hooks';

export enum BuildStep {
  All = 'Running Hosanna roku build',
  LoadingInputs = 'Loading source files',
  LoadingTSProgram = 'Loading TypeScript Program',
  Transpiling = 'Transpiling',
  UpdatingGeneratedFiles = 'Updating generated files',
  FinishingSourceGeneration = 'Finishing source generation',
  WritingFilesToDisk = 'Writing files to disk',
  CopyingStaticFiles = 'Copying static files',
  StartingSourceGenerator = "Initializing source generator",
  AddNonCodeFilesToBuild = "Adding non-code files to build",
  // test running steps:
  Spacer1 = 'SPACER',
  TestRunAll = 'Running in emulator',
  TestRunCleanup = 'Cleaning up emulator',
  TestRunBrsEngineSetup = 'Setting up brs engine',
  TestRunExecute = 'Executing test',
  TestRunProcess = 'Processing test result',
}

const stepStartTimes: Map<BuildStep, number> = new Map();
const stepDurations: Map<BuildStep, number> = new Map();
let overallStartTime: number | undefined;

// Timeout management
let timeoutInterval: NodeJS.Timeout | undefined;
// let timeoutCallback: ((maxSeconds: number, actualSeconds: number) => void) | undefined;
let timeoutExceeded = false;
let timeoutMaxSeconds = 0;
let timeoutActualSeconds = 0;
let buildInProgress = false;

export function startBuildStep(buildStep: BuildStep) {
  console.info();
  console.info('--------------------');
  console.info(`Starting ${buildStep}`);
  const startTime = performance.now();
  stepStartTimes.set(buildStep, startTime);
  stepDurations.delete(buildStep); // Remove any previous duration entry

  if (buildStep === BuildStep.All) {
    overallStartTime = startTime;
    buildInProgress = true;
  }
}

export function endBuildStep(buildStep: BuildStep) {
  const startTime = stepStartTimes.get(buildStep);
  if (startTime !== undefined) {
    const duration = performance.now() - startTime;
    stepDurations.set(buildStep, duration); // Store the duration
    logDuration(buildStep, startTime);
    stepStartTimes.delete(buildStep);
  } else {
    console.warn(`No start time found for build step: ${buildStep}`);
  }
  console.info();
}

export function printTimeReport(): void {
  console.info();
  console.info('====================');
  console.info('Build Step Time Report');
  console.info('====================');
  for (const step of Object.values(BuildStep)) {
    const duration = stepDurations.get(step);

    if (duration !== undefined) {
      console.info(`- ${step}: ${duration.toFixed(2)} ms`);
    } else {
      console.info(`- ${step}: Not recorded`);
    }
  }
  console.info('====================');
}

export function getOverallBuildDurationMs(): number | undefined {
  const duration = stepDurations.get(BuildStep.All);
  if (typeof duration === 'number') {
    return duration;
  }
  if (overallStartTime != null) {
    return performance.now() - overallStartTime;
  }
  return undefined;
}

export function markBuildComplete(): void {
  buildInProgress = false;
}

/**
 * Reset only timeout-specific state for a new program run
 * This ensures each program run has independent timeout checking
 * WITHOUT interfering with the build timing system
 */
export function resetTimeoutState(): void {
  console.info(`⏰ Resetting timeout state for new program run`);
  stopTimeoutChecking();
  timeoutExceeded = false;
  timeoutActualSeconds = 0;
  buildInProgress = false;
}

// Add cleanup function to clear all timer-related state
export function cleanupTimerState(): void {
  resetTimeoutState();

  // Clear any remaining references
  // timeoutCallback = undefined;
  // timeoutInterval = undefined;
}

/**
 * Start periodic timeout checking during the build process
 * @param maxSeconds Maximum allowed build time in seconds
 * @param callback Function to call when timeout is exceeded
 * @param checkIntervalMs How often to check (default: every 5 seconds)
 */
export function startTimeoutChecking(
  maxSeconds: number,
  callback: (maxSeconds: number, actualSeconds: number) => void,
  checkIntervalMs: number = 5000
): void {
  // Clear any existing timeout
  stopTimeoutChecking();

  // timeoutCallback = callback;
  timeoutExceeded = false;
  timeoutMaxSeconds = maxSeconds;
  timeoutActualSeconds = 0;

  console.info(`⏰ Setting up timeout interval: ${checkIntervalMs}ms, max: ${maxSeconds}s`);
  timeoutInterval = setInterval(() => {
    const durationMs = getOverallBuildDurationMs();
    if (typeof durationMs === 'number') {
      const actualSeconds = durationMs / 1000;
      console.info(`⏰ Timeout check: ${actualSeconds.toFixed(3)}s vs ${maxSeconds}s limit`);
      if (actualSeconds > maxSeconds && buildInProgress) {
        console.info(`⏰ Timeout exceeded: ${actualSeconds.toFixed(3)}s > ${maxSeconds}s (checking every ${checkIntervalMs}ms)`);
        stopTimeoutChecking();
        timeoutExceeded = true;
        timeoutActualSeconds = actualSeconds;
      }
    } else {
      console.info(`⏰ Timeout check: no duration available yet`);
    }
  }, checkIntervalMs);
}

/**
 * Stop periodic timeout checking and clean up resources
 */
export function stopTimeoutChecking(): void {
  if (timeoutInterval) {
    console.info(`⏰ Stopping timeout checking (interval was running)`);
    clearInterval(timeoutInterval);
    timeoutInterval = undefined;
  } else {
    console.info(`⏰ Stopping timeout checking (no interval was running)`);
  }
  // timeoutCallback = undefined;
  timeoutExceeded = false;
  timeoutMaxSeconds = 0;
  timeoutActualSeconds = 0;
  buildInProgress = false;
}

/**
 * Check if timeout was exceeded during the build
 */
export function wasTimeoutExceeded(): { exceeded: boolean; maxSeconds: number; actualSeconds: number } {
  return {
    exceeded: timeoutExceeded,
    maxSeconds: timeoutMaxSeconds,
    actualSeconds: timeoutActualSeconds
  };
}

function logDuration(label: number | string, start: number) {
  const duration = performance.now() - start;
  console.info();
  console.info(`⏱️ Completed ${label} in ${duration.toFixed(2)} ms`);
}

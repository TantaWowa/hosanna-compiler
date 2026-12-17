#!/usr/bin/env node

import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import { ProgramBuilder } from './ProgramBuilder.js';
import fs from 'fs';
import { clearBuildCache } from './build-cache.js';
import {
  applyCliParsedStringOverrides,
  normalizeAndResolveConfig,
  parseBuildFlagsString,
  parseTranspileOptionsString
} from './config-utils.js';
import { formatCliError } from './cli-error.js';
import { BUILD_DATE, VERSION } from './build-flags.js';

const buildVersion = VERSION || 'unknown';
const buildDate = formatBuildDate(BUILD_DATE);

console.info(`hosanna-transpiler: Version: ${buildVersion} (build date: ${buildDate})`);


const options: any = yargs(hideBin(process.argv))
  .wrap(null)
  .usage(
    '$0',
    `Hosanna transpiler — Converts TypeScript into Roku's BrightScript language\nVersion: ${buildVersion}\nBuild Date: ${buildDate}`
  )
  .version(buildVersion)
  .help('help', 'View help information about this tool.')
  .option('project', {
    type: 'string',
    description: 'Path to a hsconfig.json project file.'
  })
  .option('update', {
    type: 'boolean',
    description: 'Show how to update the compiler through npm or hst.'
  })
  .option('diagnosticLevel', {
    type: 'string',
    description: 'Specify what diagnostic types should be printed to the console. Defaults to \'warn\''
  })
  .option('logLevel', {
    type: 'string',
    description: 'Specify the log level for console output. Defaults to \'log\''
  })
  .option('clearCache', {
    type: 'boolean',
    description: 'Clear the build cache for the project, then build.'
  })
  .option('ignoreVersionMismatch', {
    type: 'boolean',
    description: 'Ignore version mismatch between hosanna.json transpiler-version and current transpiler version.'
  })
  .option('forceRebuild', {
    type: 'boolean',
    description: 'Force a rebuild even if the build cache indicates no changes detected.'
  })
  .option('buildFlags', {
    type: 'string',
    description:
      'Override hsconfig buildFlags (comma-separated KEY:true|false). Later entries win for duplicate keys. Example: PERF_A:true, PERF_B:false'
  })
  .option('transpileOptions', {
    type: 'string',
    description:
      'Override hsconfig transpileOptions (comma-separated key:value). Example: logLevel:off or logLevel:"warn", emitLogTimings:false, remoteLog:true, optimizeModuleConsts:false, optimizeConditionalAssignments:false, preserveObjectKeyCase:true, strictObjectEquality:true'
  })
  .check(argv => {
    const diagnosticLevel = argv.diagnosticLevel as string;
    if (diagnosticLevel && !['error', 'warn', 'hint', 'info', 'transpileError'].includes(diagnosticLevel)) {
      throw new Error(`Invalid diagnostic level "${diagnosticLevel}". Value can be "error", "warn", "hint", "info", "transpileError".`);
    }
    const logLevel = argv.logLevel as string;
    if (logLevel && !['off', 'log', 'error', 'warn', 'info', 'debug', 'trace'].includes(logLevel)) {
      throw new Error(`Invalid log level "${logLevel}". Value can be "off", "log", "error", "warn", "info", "debug", "trace".`);
    }
    try {
      if (typeof argv.buildFlags === 'string') {
        parseBuildFlagsString(argv.buildFlags);
      }
      if (typeof argv.transpileOptions === 'string') {
        parseTranspileOptionsString(argv.transpileOptions);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(msg);
    }
    return true;
  })
  .argv;

main();

async function main() {
  if (options.update) {
    printUpdateInstructions();
    return;
  }

  if (!options.project) {
    options.project = 'hsconfig.json';
  }

  // Check if project file exists, show help if it doesn't
  if (!fs.existsSync(options.project)) {
    console.error(`Error: Project file '${options.project}' not found.`);
    yargs.showHelp();
    process.exit(1);
  }

  if (options.clearCache) {
    try {
      // Load and normalize config to get outDir
      const config = normalizeAndResolveConfig(applyCliParsedStringOverrides(options));
      const outDir = config.outDir;

      if (fs.existsSync(outDir)) {
        clearBuildCache(outDir);
        console.info(`✅ Build cache cleared for: ${outDir}`);
      } else {
        console.info(`ℹ️  Output directory does not exist: ${outDir}`);
        console.info('   No cache to clear.');
      }
      // fall through to the build below - clearCache clears, then builds
    } catch (err: any) {
      console.error(`Error clearing cache: ${err?.message || err}`);
      process.exit(1);
    }
  }

  try {
    const builder = new ProgramBuilder(true);

    await builder.run(applyCliParsedStringOverrides(options)!);
    console.info('Build succeeded');
  } catch (err) {
    console.error(formatCliError(err));
    process.exit(1);
  }
}

function formatBuildDate(rawBuildDate: unknown): string {
  if (typeof rawBuildDate !== 'string' || rawBuildDate.length === 0) {
    return 'unknown';
  }

  const date = new Date(rawBuildDate);
  if (Number.isNaN(date.getTime())) {
    return rawBuildDate;
  }

  return date.toLocaleString();
}

/** npm owns compiler versions and lockfiles; the executable never replaces itself. */
function printUpdateInstructions(): void {
  console.info(
    'Update a project dependency with:\n' +
    '  npm install --save-dev --save-exact @tantawowa/hsc@latest\n' +
    'For an hst-managed bin/hsc installation, choose a version with:\n' +
    '  hst compiler:list\n' +
    '  hst compiler:install <version>\n' +
    'For a global npm installation:\n' +
    '  npm install --global @tantawowa/hsc@latest'
  );
}

import { Program } from './Program.js';
import { DiagnosticMessages } from './DiagnosticMessages.js';
import { DiagnosticSeverity } from './DiagnosticSeverity.js';

/**
 * Build-time completeness check for lowering-injected runtime classes.
 *
 * Transpiler lowerings create hidden source requirements that the TypeScript
 * import graph cannot see — e.g. `Date.now()` becomes
 * `hs_getStaticMemberByClassName("HsDate", "now")()`. When the referenced
 * class is not part of the build, the failure happens late, on device, as a
 * non-function call. This check scans the transpiled output for literal
 * runtime class lookups and fails the build when a referenced class is
 * missing. See hosanna-ui docs/hosanna-ui-core-extraction-notes.md.
 */

// Names resolvable without a user class in the build — provided by
// hs_bridge_core.brs itself.
const BUILT_IN_RUNTIME_CLASSES = new Set(['RegExp', 'Error', 'Number', 'String']);

// Only the lowering-injected static-member form is checked. hs_getClassByName
// is a runtime lookup API whose "not found → invalid" result is a legitimate,
// handled outcome for caller code; static-member lookups produced by
// lowerings (Date.now() → HsDate.now, HsPromise statics) are always bugs
// when the class is missing.
const LOOKUP_PATTERN = /hs_getStaticMemberByClassName\("([^"]+)"/g;

export function validateCoreRuntimeClasses(program: Program): void {
  if (program.config.sourceGenerationOptions.platform !== 'roku') {
    return;
  }

  const knownClasses = program.moduleManager.globalClasses;
  const reported = new Set<string>();
  // Standalone runtimes (libraries, games) declared their intent to be
  // self-contained — missing core classes fail the build. Everything else
  // gets a warning so synthetic/partial programs keep building.
  const severity = program.config.libraryMode === 'standalone' || program.config.includeHosannaCore === true
    ? DiagnosticSeverity.Error
    : DiagnosticSeverity.Warning;

  for (const file of Object.values(program.files)) {
    // only scan transpiled TS output — static brs/text files manage their own scope
    if (!file.needsTranpsile || !file.transpiledCode) {
      continue;
    }

    for (const match of file.transpiledCode.matchAll(LOOKUP_PATTERN)) {
      const raw = match[1];
      // "path,ClassName" disambiguation format — the class name is the tail
      const className = raw.includes(',') ? raw.split(',').pop()!.trim() : raw;
      if (
        !className ||
        reported.has(className) ||
        BUILT_IN_RUNTIME_CLASSES.has(className) ||
        knownClasses.has(className)
      ) {
        continue;
      }
      reported.add(className);
      const referencedFrom = file.destinationPkgPath ?? file.resolvedSourcePath ?? 'transpiled output';
      program.projectFile.addDiagnostic(DiagnosticMessages.missingCoreRuntimeClass(className, referencedFrom, severity) as any);
    }
  }
}

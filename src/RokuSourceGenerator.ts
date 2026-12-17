import { SourceGenerator } from './SourceGenerator.js';

import { HsFile } from './HsFile.js';
import * as path from 'path';

export function executeRokuPlatformFinish(sourceGenerator: SourceGenerator) {
  const scriptTemplates = sourceGenerator.generationOptions.xmlScriptTemplates;

  if (!scriptTemplates || scriptTemplates.length === 0) {
    console.warn('No XML script templates defined.');
    return;
  }

  for (const template of scriptTemplates) {
    const file = sourceGenerator.nonTranspiledFilesByPath[template.path];
    if (!file) {
      // a missing template (e.g. no HosannaApp.xml in a standalone library
      // build) must not abort processing of the remaining templates
      console.warn(`Failed to read XML template file: ${template.path}`);
      continue;
    }

    // Generate the script import tags based on the scope
    const scriptImports = generateScriptImports(sourceGenerator, template.scope, file);

    // Replace the placeholder in the XML content with the script imports
    file._fileContents = file.fileContents.replace(
      template.scriptPlaceholder,
      scriptImports.join('\n')
    );
  }
}

function generateScriptImports(sourceGenerator: SourceGenerator, scopes: string[], file: HsFile): string[] {
  const scriptImports: string[] = [];

  addScriptImportsFromCollection(sourceGenerator.outputFilesByPath, scopes, file, scriptImports);
  addScriptImportsFromCollection(sourceGenerator.nonTranspiledFilesByPath, scopes, file, scriptImports);
  return scriptImports;
}
function addScriptImportsFromCollection(files: Record<string, HsFile>, scopes: string[], file: HsFile, scriptImports: string[]) {

  for (const filePath of Object.keys(files).filter((path) => path.endsWith('.brs') || path.endsWith('.ts'))) {
    const otherFile = files[filePath];
    if (otherFile.destinationPkgPath.startsWith('..') && otherFile.subFiles.length === 0) {
      continue;
    }
    const isCodeBehind = 'hs-codebehind-for' in otherFile;
    const targetXmlPath = otherFile['hs-codebehind-for'];

    // Only include script if:
    // 1. Not a codebehind file
    // 2. Or it is a codebehind file and the target XML matches the file's destination
    if (otherFile.isTaggedInScope(scopes) && (!isCodeBehind || targetXmlPath === file.destinationPkgPath)) {
      const destinationPath = getPkgUriForComponentScript(otherFile.destinationPkgPath);
      if (!destinationPath) {
        continue;
      }
      const scriptTag = `<script type="text/brightscript" uri="${destinationPath}" />`;
      scriptImports.push(scriptTag);
    }
  }
}

function getPkgUriForComponentScript(destinationPkgPath: string): string | undefined {
  const normalizedDestination = destinationPkgPath.replace(/\\/g, '/');
  const packagePath = path.posix.normalize(path.posix.join('components', normalizedDestination));

  if (packagePath === '..' || packagePath.startsWith('../')) {
    return undefined;
  }

  return `pkg:/${packagePath}`;
}

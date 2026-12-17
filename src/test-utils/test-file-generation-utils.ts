import * as path from 'path';
import { expect } from 'vitest';
import { readFileSync } from 'fs';
import { HsTestFile } from '../HsFile'
import { ProgramBuilder } from '../ProgramBuilder';
import { HsConfig } from '../HsConfig';


export async function transpileBrsToDisk(testFiles: HsTestFile[], options: HsConfig = {}) {
  const builder = new ProgramBuilder();
  testFiles.push(...getBridgeFiles());
  await builder.runTestFilesAndWriteToDisk(testFiles, options);

  expect(builder.program.getDiagnostics().length).toBe(0);

  console.info('traspiled Files');

  const transpiledFiles = testFiles.filter(file => !file.isPreTranspiled).map(file => {
    const testFile = new HsTestFile(file.hsFile.srcPath, file.hsFile.transpiledCode);
    testFile.path = testFile.path.replace('.ts', '.brs');
    return testFile;
  });
  console.info('> TRANSPILED FILES');
  const isPrintingFrameworkFiles = false;
  if (isPrintingFrameworkFiles) {
    console.info('<< FRAMEWORK FILES');
    for (const file of testFiles) {
      console.info(file.path + '\n' + file.getDebugContents());
    }
    console.info('>> FRAMEWORK FILES');
    console.info('');
  }
  const isPrintingTestFiles = true;
  if (isPrintingTestFiles) {
    console.info('>> CODE');
    for (const file of transpiledFiles) {
      console.info('===================================================================');
      console.info(file.path + '\n' + file.getDebugContents());
    }
    console.info('<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<');
    console.info('<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<');
    console.info('<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<');
    console.info('<< CODE');
  }
  console.info('< TRANSPILED FILES');
  transpiledFiles.push(...testFiles.filter(file => file.isPreTranspiled));
}

function getBridgeFiles(): HsTestFile[] {
  return [
    getHsBridgeCoreFile()
  ]
}

function getHsBridgeCoreFile(): HsTestFile {
  try {
    const corePath = path.join(__dirname, '../hs_bridge_core.brs');
    console.info('CORE PATH', corePath);
    const fileText = readFileSync(corePath).toString();
    const file = new HsTestFile('source/hs_bridge_core.brs', fileText, false, 'source/hs_bridge_core.brs');
    file.isPreTranspiled = true;
    return file;
  } catch (error) {
    const errorMessage = error instanceof Error
      ? `${error.message}${error.stack ? '\n' + error.stack : ''}`
      : typeof error === 'object' && error !== null
      ? JSON.stringify(error, null, 2)
      : String(error);
    console.error(`Error reading hs_bridge_core.brs:\n${errorMessage}`);
  }
}

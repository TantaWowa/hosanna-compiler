import { basename, join, resolve } from 'node:path';
import ts from 'typescript';
import { project } from './build.mjs';

export function typeScriptDiagnostics(root = resolve('differential-input')) {
  const config = JSON.parse(project({ files: {}, config: {} })['tsconfig.json']);
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root);
  const standard = ts.createCompilerHost(options, true);
  const cache = new Map();
  const libs = ts.getDefaultLibFilePath(options).slice(0, -ts.getDefaultLibFileName(options).length);
  return files => {
    const inputs = new Map(Object.entries(files).map(([name, text]) => [join(root, name), text]));
    const host = {
      ...standard,
      getCurrentDirectory: () => root,
      directoryExists: path => path === root || standard.directoryExists(path),
      fileExists: path => inputs.has(resolve(root, path)) || standard.fileExists(path),
      readFile: path => inputs.get(resolve(root, path)) ?? standard.readFile(path),
      getSourceFile(file, ...args) {
        const path = resolve(root, file);
        if (inputs.has(path)) return ts.createSourceFile(path, inputs.get(path), options.target, true);
        if (!path.startsWith(libs)) return standard.getSourceFile(file, ...args);
        if (!cache.has(path)) cache.set(path, standard.getSourceFile(file, ...args));
        return cache.get(path);
      },
    };
    const program = ts.createProgram([...inputs.keys()].sort(), options, host);
    return ts.getPreEmitDiagnostics(program).map(d => {
      const point = pos => {
        const { line, character } = d.file.getLineAndCharacterOfPosition(pos);
        return { line: line + 1, character: character + 1 };
      };
      const start = point(d.start);
      const end = point(d.start + (d.length ?? 0));
      if (!d.length) end.character++;
      return {
        file: basename(d.file.fileName), code: 'TS' + d.code, message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
        severity: d.category, source: 'typescript', range: { start, end },
      };
    });
  };
}

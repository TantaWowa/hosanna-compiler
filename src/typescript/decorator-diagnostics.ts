import ts from 'typescript';

function isDecoratorAwaitAssertion(error: unknown): boolean {
  return error instanceof Error && error.message === 'Debug Failure. False expression.' &&
    !!error.stack?.includes('at parseVariableDeclarationList (') && error.stack.includes('at parseDeclarationWorker (');
}

function isAwaitUsing(scanner: ts.Scanner) {
  if (scanner.scan() !== ts.SyntaxKind.UsingKeyword) return false;
  const binding = scanner.scan();
  return !scanner.hasPrecedingLineBreak() && (scanner.isIdentifier() || binding === ts.SyntaxKind.OpenBraceToken);
}

function orphanedAwaitTokens(source: ts.SourceFile, text: string) {
  const scanner = ts.createScanner(source.languageVersion, true, source.languageVariant, text);
  const tokens: ts.TextRange[] = [];
  function visit(node: ts.Node) {
    if (ts.isMissingDeclaration(node) && ts.forEachChild(node, ts.isDecorator)) {
      scanner.resetTokenState(node.end);
      if (scanner.scan() === ts.SyntaxKind.AwaitKeyword) {
        const token = { pos: scanner.getTokenStart(), end: scanner.getTokenEnd() };
        if (!isAwaitUsing(scanner)) tokens.push(token);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return tokens;
}

function originalOffset(offset: number, tokens: ts.TextRange[]) {
  for (const { pos } of tokens) {
    if (offset <= pos) break;
    offset--;
  }
  return offset;
}

export function decoratorDiagnostics(error: unknown, host: ts.CompilerHost, files: string[], options: ts.CompilerOptions) {
  if (!isDecoratorAwaitAssertion(error)) throw error;
  const repaired = new Map<ts.SourceFile, { original: ts.SourceFile; tokens: ts.TextRange[] }>();
  const diagnosticHost: ts.CompilerHost = Object.create(host);
  diagnosticHost.getSourceFile = (name, version, ...args) => {
    try {
      return host.getSourceFile(name, version, ...args);
    } catch (error) {
      if (!isDecoratorAwaitAssertion(error)) throw error;
      const text = host.readFile(name);
      if (!text) throw error;

      // TypeScript 5.9 asserts before returning a tree. Keep UTF-16 offsets even for escaped keywords.
      const probe = text.replace(/await|\\u(?:[\da-fA-F]{4}|\{[\da-fA-F]+\})/g,
        token => token === 'await' ? 'yield' : '_'.repeat(token.length));
      const original = ts.createSourceFile(name, probe, version);
      const tokens = orphanedAwaitTokens(original, text);
      if (!tokens.length) throw error;
      original.text = text;
      let start = 0;
      let separated = '';
      for (const { pos } of tokens) {
        separated += text.slice(start, pos) + ';';
        start = pos;
      }
      const file = ts.createSourceFile(name, separated + text.slice(start), version);
      repaired.set(file, { original, tokens });
      return file;
    }
  };

  const program = ts.createProgram(files, options, diagnosticHost);
  const [first] = repaired.values();
  if (!first) throw error;
  const diagnostics = ts.getPreEmitDiagnostics(program).map(diagnostic => {
    const recovery = repaired.get(diagnostic.file);
    if (!recovery || diagnostic.start === undefined) return diagnostic;
    const start = originalOffset(diagnostic.start, recovery.tokens);
    const end = originalOffset(diagnostic.start + (diagnostic.length ?? 0), recovery.tokens);
    return { ...diagnostic, file: recovery.original, start, length: end - start };
  });
  const { pos, end } = first.tokens[0];
  return { diagnostics, failure: { file: first.original, start: pos, length: end - pos } };
}

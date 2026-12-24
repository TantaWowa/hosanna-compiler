import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Program } = createRequire(process.argv[1])('./Program.js');
const run = Program.prototype.run;

Program.prototype.run = async function (...args) {
  try {
    return await run.apply(this, args);
  } finally {
    const diagnostics = this.getDiagnostics().map(({ file, ...rest }) => ({ ...rest, file: file?.srcPath }));
    writeFileSync(3, JSON.stringify(diagnostics));
  }
};

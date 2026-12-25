/* global require, process */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const { writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const load = createRequire(process.argv[1]);
const { Program } = load('./Program.js');
const printer = load('./diagnosticUtils.js');
const print = printer.printDiagnostics;
const run = Program.prototype.run;
const displayed = [];
const offsets = [];
let reused;
if (process.env.HSC_TRACE_CACHE) {
  const { ModuleCache } = load('./module-cache.js');
  const restore = ModuleCache.prototype.restore;
  reused = 0;
  ModuleCache.prototype.restore = function (...args) {
    const outcome = restore.apply(this, args);
    if (outcome === 'reused') reused++;
    return outcome;
  };
}

printer.printDiagnostics = function (...args) {
  const write = process.stdout.write;
  process.stdout.write = function (chunk, ...rest) {
    offsets.push(process.stdout.bytesWritten);
    displayed.push(chunk.toString());
    return write.call(this, chunk, ...rest);
  };
  try {
    return print.apply(this, args);
  } finally {
    process.stdout.write = write;
  }
};

Program.prototype.run = async function (...args) {
  try {
    return await run.apply(this, args);
  } finally {
    const diagnostics = this.getDiagnostics().map(({ file, ...fields }) => ({ ...fields, file: file?.srcPath }));
    process.once('exit', () => {
      writeFileSync(3, JSON.stringify({
        diagnostics, displayed, offsets, reused, stdoutBytes: process.stdout.bytesWritten, stderrBytes: process.stderr.bytesWritten,
      }));
    });
  }
};

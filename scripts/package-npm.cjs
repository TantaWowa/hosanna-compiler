#!/usr/bin/env node
/* global require, process, console, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const { execFileSync } = require('node:child_process');
const { argumentsFor, preparePackages } = require('./npm-distribution.cjs');
try {
  const options = argumentsFor(process.argv.slice(2), ['--version', '--binaries', '--output', '--visibility']);
  if (!options.binaries || !options.output || options.publish) throw new Error('Usage: package:npm -- --version X.Y.Z --binaries DIR --output DIR [--visibility private|public]');
  // The release workflow checks out the same approved revision for packaging and compilation.
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: __dirname, encoding: 'utf8' }).trim();
  const result = preparePackages({ ...options, sourceSha });
  console.log(`Packed ${result.packages.length} binary packages at ${result.version}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

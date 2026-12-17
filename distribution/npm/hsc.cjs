#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
/* global require, process, console */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';

const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');
const supported = new Set(['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64']);
const platform = `${process.platform}-${process.arch}`;

if (!supported.has(platform)) {
  console.error(`Hosanna compiler does not support this host: ${platform}. Supported hosts: ${[...supported].join(', ')}.`);
  process.exit(1);
}

const packageName = `@tantawowa/hsc-${platform}`;
let binary;
try {
  const installed = require(`${packageName}/package.json`);
  if (installed.version !== version) {
    throw new Error(`Expected ${version}, found ${installed.version}.`);
  }
  binary = require.resolve(`${packageName}/bin/hsc`);
} catch (error) {
  console.error(`Cannot load ${packageName}@${version}: ${error.message}\nRun npm install --include=optional. Do not copy node_modules between different operating systems or CPUs.`);
  process.exit(1);
}

const result = spawnSync(binary, process.argv.slice(2), { stdio: 'inherit' });
if (result.error) {
  console.error(`Cannot start the Hosanna compiler: ${result.error.message}`);
  process.exit(1);
}
if (result.signal) {
  process.kill(process.pid, result.signal);
} else {
  process.exit(result.status ?? 1);
}

#!/usr/bin/env node
/**
 * Fail if hs_bridge_data.brs embeds machine-specific rootProjectPath (breaks CI/cache and other devs).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const brsPath = path.join(root, 'src', 'hs_bridge_data.brs');

let text;
try {
  text = fs.readFileSync(brsPath, 'utf8');
} catch (e) {
  console.error('check-hs-bridge-data-neutral: could not read', brsPath, e);
  process.exit(1);
}

if (text.includes('/Users/') || /\/home\//i.test(text)) {
  console.error(
    `check-hs-bridge-data-neutral: ${brsPath} must not contain absolute home-style paths. Use "" for rootProjectPath in git.`
  );
  process.exit(1);
}

const rootProjectMatch = text.match(/"rootProjectPath"\s*:\s*"([^"]*)"/);
if (!rootProjectMatch || rootProjectMatch[1] !== '') {
  console.error(
    `check-hs-bridge-data-neutral: ${brsPath} must set "rootProjectPath" to "" (empty string) for committed defaults.`
  );
  process.exit(1);
}

console.log('check-hs-bridge-data-neutral: ok');

/* eslint-disable no-undef */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const projectRoot = path.resolve(__dirname, '..');
const entryPoint = path.join(projectRoot, 'dist', 'cli.js');
const outputDir = path.join(projectRoot, 'dist', 'distro');
const outfile = path.join(outputDir, 'cli.js');

if (!fs.existsSync(entryPoint)) {
  throw new Error(`Missing distro entrypoint: ${entryPoint}`);
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

const result = esbuild.buildSync({
  entryPoints: [entryPoint],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  mainFields: ['module', 'main'],
  minify: true,
  legalComments: 'external',
  metafile: true,
  sourcemap: false,
  logLevel: 'info'
});

let bundled = fs.readFileSync(outfile, 'utf8');
if (!bundled.startsWith('#!')) {
  bundled = `#!/usr/bin/env node\n${bundled}`;
  fs.writeFileSync(outfile, bundled);
}

fs.chmodSync(outfile, 0o755);
copyTypeScriptLibFiles();
writePkgConfig();
require('./collect-distro-notices.cjs').collectNotices(result.metafile, outputDir);
console.log(`✅ Distro bundle written to ${outfile}`);

function copyTypeScriptLibFiles() {
  const typeScriptLibDir = path.dirname(require.resolve('typescript'));
  const libFiles = fs.readdirSync(typeScriptLibDir)
    .filter(fileName => fileName === 'lib.d.ts' || /^lib\..*\.d\.ts$/.test(fileName));

  for (const fileName of libFiles) {
    fs.copyFileSync(path.join(typeScriptLibDir, fileName), path.join(outputDir, fileName));
  }

  console.log(`✅ Copied ${libFiles.length} TypeScript lib declaration files to ${outputDir}`);
}

function writePkgConfig() {
  const pkgConfigPath = path.join(outputDir, 'pkg.config.json');
  const pkgConfig = {
    pkg: {
      assets: [
        'lib*.d.ts'
      ]
    }
  };

  fs.writeFileSync(pkgConfigPath, `${JSON.stringify(pkgConfig, null, 2)}\n`);
  console.log(`✅ Distro pkg config written to ${pkgConfigPath}`);
}

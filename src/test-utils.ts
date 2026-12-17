/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

// Recursively find all .brs files in the given directories
function findBrsFiles(rootDirs: string[]): Map<string, string> {
  const brsFiles = new Map();

  function scanDirectory(dir: string, relativePath = '') {
    try {
      const entries = fs.readdirSync(dir);

      for (const entry of entries) {
        const fullPath = path.join(dir, entry);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
          scanDirectory(fullPath, path.join(relativePath, entry));
        } else if (entry.endsWith('.brs')) {
          const projectRelativePath = path.join(relativePath, entry);
          brsFiles.set(projectRelativePath, fullPath);
        }
      }
    } catch (error: any) {
      console.warn(`⚠️  Warning: Could not scan directory ${dir}: ${error.message}`);
    }
  }

  for (const rootDir of rootDirs) {
    if (!fs.existsSync(rootDir)) {
      console.warn(`⚠️  Warning: Directory ${rootDir} does not exist`);
      continue;
    }

    scanDirectory(rootDir);
  }

  return brsFiles;
}

// Exported function for test setup
export function generateEmbeddedBrsFileForTests() {
  const projectRoot = path.resolve(__dirname, '..');
  const srcDir = path.join(projectRoot, 'src');

  console.info('🔍 Scanning for .brs files ...');
  const brsFiles = findBrsFiles([srcDir]);

  if (brsFiles.size === 0) {
    console.warn('⚠️  No .brs files found in the specified directories');
  } else {
    console.info(`📁 Found ${brsFiles.size} .brs files:`);
    for (const [relativePath] of brsFiles) {
      console.info(`   - ${relativePath}`);
    }
  }

  // Read and escape content, then set in embedded-brs-files-map.js
  const embeddedFiles = new Map();
  for (const [relativePath, fullPath] of brsFiles) {
    try {
      const fileContent = fs.readFileSync(fullPath, 'utf8');
      const escapedContent = fileContent
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$/g, '\\$');
      embeddedFiles.set(relativePath, escapedContent);
    } catch (error: any) {
      console.warn(`⚠️  Warning: Could not read file ${fullPath}: ${error.message}`);
      embeddedFiles.set(relativePath, ''); // Failed to read file
    }
  }

  // Set the embedded files in the runtime map
  try {
    const { setEmbeddedBrsFiles } = require('./embedded-brs-files-map.js');
    if (embeddedFiles.size === 0) {
      console.warn('⚠️  No embedded .brs files generated; keeping previous embedded map to avoid clearing runtime files');
    } else {
      setEmbeddedBrsFiles(embeddedFiles);
      console.info(`📊 Embedded ${brsFiles.size} .brs files (in-memory for tests)`);
    }
  } catch (err) {
    console.error('Failed to set embedded brs files for tests:', err);
  }
}

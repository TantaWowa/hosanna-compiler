/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

// Recursively find all .brs files in the given directories
function findBrsFiles(rootDirs) {
  const brsFiles = new Map();

  for (const rootDir of rootDirs) {
    if (!fs.existsSync(rootDir)) {
      console.warn(`⚠️  Warning: Directory ${rootDir} does not exist`);
      continue;
    }

    function scanDirectory(dir, relativePath = '') {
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
      } catch (error) {
        console.warn(`⚠️  Warning: Could not scan directory ${dir}: ${error.message}`);
      }
    }

    scanDirectory(rootDir);
  }

  return brsFiles;
}

// Read the .brs files and generate embedded content
function generateEmbeddedBrsFiles() {
  const projectRoot = path.resolve(__dirname, '..');
  const srcDir = path.join(projectRoot, 'src');

  // Directories to scan for .brs files
  const rootDirs = [srcDir];

  console.log('🔍 Scanning for .brs files ...');
  const brsFiles = findBrsFiles(rootDirs);

  if (brsFiles.size === 0) {
    console.warn('⚠️  No .brs files found in the specified directories');
  } else {
    console.log(`📁 Found ${brsFiles.size} .brs files:`);
    for (const [relativePath] of brsFiles) {
      console.log(`   - ${relativePath}`);
    }
  }

  let embeddedContent = `
// Auto-generated file - do not edit manually

function getEmbeddedBrsFiles() {
  const files = new Map();
`;

  // Generate the map entries
  for (const [relativePath, fullPath] of brsFiles) {
    try {
      const fileContent = fs.readFileSync(fullPath, 'utf8');
      // Escape backticks and template literals in the content
      const escapedContent = fileContent
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$/g, '\\$');

      embeddedContent += `  files.set('${relativePath}', \`${escapedContent}\`);\n`;
    } catch (error) {
      console.warn(`⚠️  Warning: Could not read file ${fullPath}: ${error.message}`);
      embeddedContent += `  files.set('${relativePath}', ''); // Failed to read file\n`;
    }
  }

  embeddedContent += `  return files;
}

function getEmbeddedBrsFile(filePath) {
  return getEmbeddedBrsFiles().get(filePath) || '';
}

module.exports = {
  getEmbeddedBrsFiles,
  getEmbeddedBrsFile
};
`;

  // Write the generated file only to dist
  const distOutputPath = path.join(projectRoot, 'dist', 'embedded-brs-files-map.js');

  // Ensure the output file exists before writing (create if not exist)
  if (!fs.existsSync(distOutputPath)) {
    fs.writeFileSync(distOutputPath, '', 'utf8');
  }

  fs.writeFileSync(distOutputPath, embeddedContent);
  console.log(`📊 Embedded ${brsFiles.size} .brs files`);
}

generateEmbeddedBrsFiles();

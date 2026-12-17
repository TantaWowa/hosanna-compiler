import * as path from 'path';
import { HsFile, HsTestFile } from './HsFile.js';
import { FinalizedHsConfig } from './HsConfig.js';
import { Program } from './Program.js';

export class TestProgram extends Program {

  constructor(config: FinalizedHsConfig) {
    super(config);
  }

  override async run() {
    this.parseFiles();
    await this.execute();
  }

  // override addNonCodeFilesToBuild() {
  //   //do nothing
  // }

  override parseFiles() {
    console.info("loading ASTs for virtualized files...");

    for (const file of this.config.files as HsTestFile[]) {
      const hsFile = new HsFile(file.path, file.contents);
      hsFile.globalFile = this.projectFile;
      //TODO - we might want a better way to override this.
      if (!hsFile.destinationPkgPath) {
        hsFile.setDestinationPkgPath(hsFile.srcPath);
      }
      // hsFile.setOutPath(path.resolve(this.config.outDir, file.destinationPkgPath || hsFile.srcPath).replace('.ts', hsFile.destinationExtension));
      hsFile.setOutPath(path.resolve(this.config.outDir, hsFile.destinationPkgPath || hsFile.srcPath).replace('.ts', hsFile.destinationExtension));
      if (hsFile.extension === '.ts') {
        // hsFile.outPath = replaceExtension(path.resolve(this.config.outDir, hsFile.srcPath), '.ts', hsFile.destinationExtension);
        // hsFile.setOutPath(hsFile.outPath.replace('.ts', hsFile.destinationExtension));
        hsFile.setDestinationPkgPath(hsFile.destinationPkgPath.replace('.ts', hsFile.destinationExtension));
      } else {
        hsFile.setOutPath(path.resolve(this.config.outDir, hsFile.srcPath));
      }
      hsFile.resolvedSourcePath = path.resolve(this.config.rootDir, hsFile.srcPath)
      file.setHsFile(hsFile);

      // this.files[file.path] = hsFile;
      this.files[file.destinationPkgPath || file.path] = hsFile;
      if (hsFile.extension === '.ts') {
        this.parser.parse(hsFile);
      }
    }
  }

}


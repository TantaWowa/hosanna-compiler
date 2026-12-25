import * as path from 'path';
import { HsFile, HsTestFile } from './HsFile.js';
import { FinalizedHsConfig } from './HsConfig.js';
import { Program } from './Program.js';

export class TestProgram extends Program {

  constructor(config: FinalizedHsConfig) {
    super(config);
  }

  override async run() {
    this.loadInputs();
    await this.execute();
  }

  override loadInputs() {
    console.info("loading virtual source files...");

    for (const file of this.config.files as HsTestFile[]) {
      const hsFile = new HsFile(file.path, file.contents);
      hsFile.globalFile = this.projectFile;
      //TODO - we might want a better way to override this.
      if (!hsFile.destinationPkgPath) {
        hsFile.setDestinationPkgPath(hsFile.srcPath);
      }
      hsFile.setOutPath(path.resolve(this.config.outDir, hsFile.destinationPkgPath || hsFile.srcPath).replace('.ts', hsFile.destinationExtension));
      if (hsFile.extension === '.ts') {
        hsFile.setDestinationPkgPath(hsFile.destinationPkgPath.replace('.ts', hsFile.destinationExtension));
      } else {
        hsFile.setOutPath(path.resolve(this.config.outDir, hsFile.srcPath));
      }
      hsFile.resolvedSourcePath = path.resolve(this.config.rootDir, hsFile.srcPath)
      file.setHsFile(hsFile);

      this.files[file.destinationPkgPath || file.path] = hsFile;
      if (hsFile.extension === '.ts') {
        this.registerInput(hsFile);
      }
    }
  }

}


import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fastGlob from 'fast-glob';
import ts from 'typescript';
import type { FinalizedHsConfig } from './HsConfig.js';
import { getTestTmpFolder } from './utils.js';

type Fingerprints = Record<string, string>;
export interface OutputManifest {
  files: Fingerprints;
  sources: Fingerprints;
}

function excludedOutput({ outDir, rootDir }: FinalizedHsConfig) {
  return outDir === rootDir || rootDir.startsWith(outDir + path.sep) ? [] : [outDir];
}

export function sourceGlobIgnores(config: FinalizedHsConfig) {
  return ['**/node_modules/**', ...excludedOutput(config).map(dir => fastGlob.convertPathToPattern(dir) + '/**')];
}

export function sourceReadDirectory(config: FinalizedHsConfig): typeof ts.sys.readDirectory {
  const dirs = excludedOutput(config);
  return (root, extensions, excludes, includes, depth) =>
    ts.sys.readDirectory(root, extensions, [...(excludes ?? []), ...dirs], includes, depth);
}

function trackedFiles(root: string): Set<string> | undefined {
  for (let dir = root; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (!existsSync(path.join(dir, '.git'))) continue;
    const git = spawnSync('git', ['ls-files', '-z', '--', '.'], {
      cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    if (git.status !== 0 || git.error) return;
    return new Set(git.stdout.split('\0').map(file => file.toLowerCase()));
  }
  return new Set();
}

export function isLinkedOutput(cwd: string, file: string) {
  let current = cwd;
  if (!file.startsWith(cwd + path.sep)) {
    const temp = path.resolve(getTestTmpFolder());
    if (file.startsWith(temp + path.sep)) current = temp;
  }
  for (const segment of path.relative(current, file).split(path.sep)) {
    current = path.join(current, segment);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return false;
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1)) return true;
  }
  return false;
}

export class BuildOutputs {
  private readonly root: string;
  private readonly sources?: string;
  private readonly previous = new Map<string, { bytes: Buffer; mode: number } | undefined>();

  constructor(private readonly cwd: string, private readonly outDir: string, sourceOutputFolder?: string) {
    this.root = path.dirname(outDir);
    if (sourceOutputFolder) this.sources = path.resolve(sourceOutputFolder);
  }

  beforeWrite = (file: string) => {
    if (this.previous.has(file)) return;
    if (isLinkedOutput(this.cwd, file)) throw new Error(`Refusing to write through linked output: ${file}`);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) this.previous.set(file, undefined);
    else if (stat.isFile()) this.previous.set(file, { bytes: readFileSync(file), mode: stat.mode });
  };

  rollback() {
    for (const [file, original] of this.previous) {
      if (isLinkedOutput(this.cwd, file)) continue;
      if (original === undefined) {
        if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) unlinkSync(file);
      } else {
        writeFileSync(file, original.bytes);
        chmodSync(file, original.mode);
      }
    }
    this.previous.clear();
  }

  private fingerprint(root: string, name: string, checked: Set<string>) {
    if (!name || path.isAbsolute(name) || name.includes('\0') ||
      name.split(path.sep).some(part => !part || part.startsWith('.') || part === 'node_modules')) return;
    const file = path.join(root, name);
    if (!file.startsWith(path.resolve(this.cwd) + path.sep) && root !== this.sources) return;
    try {
      const dir = path.dirname(file);
      if (!checked.has(dir)) {
        if (isLinkedOutput(this.cwd, dir)) return;
        for (let current = dir; current !== root; current = path.dirname(current)) {
          if (existsSync(path.join(current, '.git'))) return;
        }
        checked.add(dir);
      }
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.nlink !== 1) return;
      return createHash('sha256').update(this.cwd).update('\0').update(this.outDir).update('\0')
        .update(file).update('\0').update(readFileSync(file)).digest('hex');
    } catch {
      return;
    }
  }

  snapshot() {
    const outputs: OutputManifest = { files: {}, sources: {} };
    const checked = new Set<string>();
    for (const [file, original] of this.previous) {
      if (original !== undefined) continue;
      const source = this.sources && file.startsWith(this.sources + path.sep);
      const root = source ? this.sources : this.root;
      const name = path.relative(root, file);
      const digest = this.fingerprint(root, name, checked);
      if (digest) (source ? outputs.sources : outputs.files)[name] = digest;
    }
    return outputs;
  }

  removeUnchanged(outputs?: OutputManifest) {
    this.removeFiles(this.root, outputs?.files);
    if (this.sources) this.removeFiles(this.sources, outputs?.sources);
  }

  private removeFiles(root: string, files?: Fingerprints) {
    if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) return;
    if (isLinkedOutput(this.cwd, root)) return;
    const tracked = trackedFiles(root);
    if (!tracked) return;
    const checked = new Set<string>();
    for (const [name, digest] of Object.entries(files)) {
      if (typeof digest !== 'string' || tracked.has(name.toLowerCase())) continue;
      if (this.fingerprint(root, name, checked) === digest) unlinkSync(path.join(root, name));
    }
  }
}

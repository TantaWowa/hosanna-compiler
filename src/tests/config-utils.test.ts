import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { tmpdir } from 'os';
import {
  findLocalHscConfigPath,
  getGlobalHscConfigPath,
  normalizeAndResolveConfig
} from '../config-utils';

let tempDirs: string[] = [];
const originalHscConfig = process.env.HSC_CONFIG;

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'hsc-config-utils-'));
  tempDirs.push(dir);
  return dir;
}

function writeJson(filePath: string, value: unknown) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(value, undefined, 2));
}

function writeText(filePath: string, value: string) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, value);
}

function withHscConfig<T>(configPath: string | undefined, callback: () => T): T {
  const previous = process.env.HSC_CONFIG;
  if (configPath === undefined) {
    delete process.env.HSC_CONFIG;
  } else {
    process.env.HSC_CONFIG = configPath;
  }
  try {
    return callback();
  } finally {
    if (previous === undefined) {
      delete process.env.HSC_CONFIG;
    } else {
      process.env.HSC_CONFIG = previous;
    }
  }
}

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tempDirs = [];
  if (originalHscConfig === undefined) {
    delete process.env.HSC_CONFIG;
  } else {
    process.env.HSC_CONFIG = originalHscConfig;
  }
});

describe('config-utils', () => {
  describe('normalizeAndResolveConfig', () => {
    it('should allow CLI logLevel to override config file logLevel', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {
        logLevel: 'info',
        rootDir: '/test'
      });

      const result = withHscConfig(undefined, () => normalizeAndResolveConfig({
        project: projectPath,
        logLevel: 'debug'
      } as any));

      expect(result.logLevel).toBe(4); // 'debug' maps to 4 in logLevelByName
    });

    it('should use config file logLevel when no CLI override is provided', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {
        logLevel: 'info',
        rootDir: '/test'
      });

      const result = withHscConfig(undefined, () => normalizeAndResolveConfig({
        project: projectPath
      }));

      expect(result.logLevel).toBe(3); // 'info' maps to 3 in logLevelByName
    });
  });

  describe('persistent .hsc diagnostic config', () => {
    it('resolves the default global config path under ~/.hsc/config.json', () => {
      expect(getGlobalHscConfigPath({}, '/home/dev')).toEqual({
        path: '/home/dev/.hsc/config.json',
        explicit: false
      });
    });

    it('loads global config from HSC_CONFIG', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const globalConfigPath = join(root, 'global-hsc.json');
      writeJson(projectPath, {});
      writeJson(globalConfigPath, {
        diagnosticLevel: 'hint',
        diagnosticSeverityOverrides: {
          1138: 'hint'
        }
      });

      const result = withHscConfig(globalConfigPath, () => normalizeAndResolveConfig({
        project: projectPath
      }));

      expect(result.diagnosticLevel).toBe('hint');
      expect(result.diagnosticSeverityOverrides).toMatchObject({
        'HS-1138': 'hint'
      });
    });

    it('finds local config by walking up to the project cwd', () => {
      const root = makeTempDir();
      const projectRoot = join(root, 'app');
      const nestedCwd = join(projectRoot, 'src', 'feature');
      const localConfigPath = join(projectRoot, '.hsc', 'config.json');
      mkdirSync(nestedCwd, { recursive: true });
      writeJson(localConfigPath, {
        diagnosticLevel: 'hint'
      });

      expect(findLocalHscConfigPath(projectRoot, nestedCwd)).toBe(localConfigPath);
    });

    it('loads local config from the effective project cwd', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {});
      writeJson(join(root, '.hsc', 'config.json'), {
        diagnosticSeverityOverrides: {
          'hs-1138': 'hint'
        }
      });

      const result = withHscConfig(undefined, () => normalizeAndResolveConfig({
        project: projectPath
      }));

      expect(result.diagnosticSeverityOverrides).toMatchObject({
        'HS-1138': 'hint'
      });
    });

    it('allows local config to override global config', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const globalConfigPath = join(root, 'global-hsc.json');
      writeJson(projectPath, {});
      writeJson(globalConfigPath, {
        diagnosticLevel: 'error',
        diagnosticSeverityOverrides: {
          'HS-1138': 'warn',
          'HS-1119': 'warn'
        }
      });
      writeJson(join(root, '.hsc', 'config.json'), {
        diagnosticLevel: 'hint',
        diagnosticSeverityOverrides: {
          'HS-1138': 'hint'
        }
      });

      const result = withHscConfig(globalConfigPath, () => normalizeAndResolveConfig({
        project: projectPath
      }));

      expect(result.diagnosticLevel).toBe('hint');
      expect(result.diagnosticSeverityOverrides).toMatchObject({
        'HS-1119': 'warn',
        'HS-1138': 'hint'
      });
    });

    it('allows hsconfig to override persistent .hsc config', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {
        diagnosticLevel: 'warn',
        diagnosticSeverityOverrides: {
          'HS-1138': 'warn'
        }
      });
      writeJson(join(root, '.hsc', 'config.json'), {
        diagnosticLevel: 'hint',
        diagnosticSeverityOverrides: {
          'HS-1138': 'hint'
        }
      });

      const result = withHscConfig(undefined, () => normalizeAndResolveConfig({
        project: projectPath
      }));

      expect(result.diagnosticLevel).toBe('warn');
      expect(result.diagnosticSeverityOverrides).toMatchObject({
        'HS-1138': 'warn'
      });
    });

    it('allows CLI/programmatic config to override hsconfig and .hsc config', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {
        diagnosticLevel: 'warn',
        diagnosticSeverityOverrides: {
          'HS-1138': 'warn',
          'HS-1119': 'warn'
        }
      });
      writeJson(join(root, '.hsc', 'config.json'), {
        diagnosticLevel: 'error',
        diagnosticSeverityOverrides: {
          'HS-1138': 'error'
        }
      });

      const result = withHscConfig(undefined, () => normalizeAndResolveConfig({
        project: projectPath,
        diagnosticLevel: 'hint',
        diagnosticSeverityOverrides: {
          'HS-1138': 'hint'
        }
      }));

      expect(result.diagnosticLevel).toBe('hint');
      expect(result.diagnosticSeverityOverrides).toMatchObject({
        'HS-1119': 'warn',
        'HS-1138': 'hint'
      });
    });

    it('rejects relative HSC_CONFIG values', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      writeJson(projectPath, {});

      expect(() => withHscConfig('relative/config.json', () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(/HSC_CONFIG.*relative\/config\.json/);
    });

    it('rejects missing explicit HSC_CONFIG files with the config path', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const missingPath = join(root, 'missing.json');
      writeJson(projectPath, {});

      expect(() => withHscConfig(missingPath, () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(new RegExp(missingPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });

    it('rejects invalid persistent config JSON and values with the config path', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const badJsonPath = join(root, 'bad-json.json');
      const badValuePath = join(root, 'bad-value.json');
      writeJson(projectPath, {});
      writeText(badJsonPath, '{');
      writeJson(badValuePath, {
        diagnosticSeverityOverrides: {
          'HS-1138': 'notice'
        }
      });

      expect(() => withHscConfig(badJsonPath, () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(new RegExp(badJsonPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      expect(() => withHscConfig(badValuePath, () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(new RegExp(badValuePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });

    it('rejects invalid persistent config diagnostic code formats', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const badCodePath = join(root, 'bad-code.json');
      writeJson(projectPath, {});
      writeJson(badCodePath, {
        diagnosticSeverityOverrides: {
          'not-a-code': 'hint'
        }
      });

      expect(() => withHscConfig(badCodePath, () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(/not-a-code/);
    });

    it('keeps persistent config diagnostic-only', () => {
      const root = makeTempDir();
      const projectPath = join(root, 'hsconfig.json');
      const globalConfigPath = join(root, 'global-hsc.json');
      writeJson(projectPath, {});
      writeJson(globalConfigPath, {
        outDir: 'not-allowed'
      });

      expect(() => withHscConfig(globalConfigPath, () => normalizeAndResolveConfig({
        project: projectPath
      }))).toThrow(/unsupported field "outDir"/);
    });
  });
});

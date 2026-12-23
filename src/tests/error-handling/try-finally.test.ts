import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], pathName: string): string {
  return files.find((file) => file.path === pathName)?.contents ?? '';
}

function getPromisesStubFile(): HsTestFile {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

describe('Error handling - synchronous try/finally', () => {
  it('runs finally once on success, thrown callback, and cleanup throw, matching TypeScript', async () => {
    function runTsScenario() {
      function execute(cb: () => void, release: () => void) {
        try {
          cb();
        } finally {
          release();
        }
      }

      const events: string[] = [];

      // 1. Success path
      let okReleases = 0;
      execute(
        () => {
          events.push('ok:cb');
        },
        () => {
          okReleases += 1;
          events.push('ok:release');
        }
      );

      // 2. Thrown callback path
      let throwReleases = 0;
      let caughtIsError = false;
      let caughtMessage = '';
      try {
        execute(
          () => {
            events.push('throw:cb');
            throw new Error('callback-boom');
          },
          () => {
            throwReleases += 1;
            events.push('throw:release');
          }
        );
      } catch (err: any) {
        events.push('throw:outer-catch');
        caughtIsError = err instanceof Error;
        caughtMessage = err.message;
      }

      // 3. Cleanup itself throws (overrides original error)
      let overrideReleases = 0;
      let overrideMessage = '';
      try {
        execute(
          () => {
            events.push('override:cb');
            throw new Error('original-boom');
          },
          () => {
            overrideReleases += 1;
            events.push('override:release');
            throw new Error('cleanup-boom');
          }
        );
      } catch (err: any) {
        events.push('override:outer-catch');
        overrideMessage = err.message;
      }

      return {
        trace: events.join(','),
        okReleases,
        throwReleases,
        caughtIsError,
        caughtMessage,
        overrideReleases,
        overrideMessage,
      };
    }

    const expected = runTsScenario();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/execute.ts',
        `export function execute(cb: () => void, release: () => void) {
  try {
    cb();
  } finally {
    release();
  }
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { execute } from './execute';

function _main() {
  const events: string[] = [];

  let okReleases = 0;
  execute(
    () => {
      events.push('ok:cb');
    },
    () => {
      okReleases = okReleases + 1;
      events.push('ok:release');
    }
  );

  let throwReleases = 0;
  let caughtIsError = false;
  let caughtMessage = '';
  try {
    execute(
      () => {
        events.push('throw:cb');
        throw new Error('callback-boom');
      },
      () => {
        throwReleases = throwReleases + 1;
        events.push('throw:release');
      }
    );
  } catch (err: any) {
    events.push('throw:outer-catch');
    caughtIsError = err instanceof Error;
    caughtMessage = (err as Error).message;
  }

  let overrideReleases = 0;
  let overrideMessage = '';
  try {
    execute(
      () => {
        events.push('override:cb');
        throw new Error('original-boom');
      },
      () => {
        overrideReleases = overrideReleases + 1;
        events.push('override:release');
        throw new Error('cleanup-boom');
      }
    );
  } catch (err: any) {
    events.push('override:outer-catch');
    overrideMessage = (err as Error).message;
  }

  ht_return([
    ht_testResult(events.join(','), '${expected.trace}', 'execution trace matches TypeScript'),
    ht_testResult(okReleases, ${expected.okReleases}, 'release runs once on success'),
    ht_testResult(throwReleases, ${expected.throwReleases}, 'release runs once on throw'),
    ht_testResult(caughtIsError, ${expected.caughtIsError}, 'rethrown Error preserves instanceof Error'),
    ht_testResult(caughtMessage, '${expected.caughtMessage}', 'rethrown Error preserves original message'),
    ht_testResult(overrideReleases, ${expected.overrideReleases}, 'release runs once when cleanup throws'),
    ht_testResult(overrideMessage, '${expected.overrideMessage}', 'cleanup throw overrides original failure'),
  ]);
}
`
      ),
    ]);

    const executeBrs = getBrsFile(suite.files, 'source/execute.brs');
    const releaseIndex = executeBrs.indexOf('release');
    const rethrowIndex = executeBrs.indexOf('throw ');
    expect(releaseIndex).toBeGreaterThan(-1);
    expect(rethrowIndex).toBeGreaterThan(releaseIndex);
  });

  it('runs finally once on early return, catch throw, and return-value evaluation before cleanup', async () => {
    function runTsScenario() {
      const log: string[] = [];

      const returnEvaluatedBeforeFinally = (): number => {
        let value = 10;
        try {
          log.push('eval:try');
          return value;
        } finally {
          value = 99;
          log.push('eval:finally:' + value);
        }
      };

      const bareEarlyReturn = (): any => {
        try {
          log.push('bare:try');
          return;
        } finally {
          log.push('bare:finally');
        }
      };

      const returnSkipsOwnCatch = (): string => {
        try {
          log.push('try-ret:try');
          return 'from-try';
        } catch {
          log.push('try-ret:catch-BAD');
          return 'from-catch';
        } finally {
          log.push('try-ret:finally');
        }
      };

      const returnFromCatchRunsFinally = (): string => {
        try {
          log.push('catch-ret:try');
          throw new Error('handled');
        } catch (e: any) {
          log.push('catch-ret:catch:' + e.message);
          return 'recovered';
        } finally {
          log.push('catch-ret:finally');
        }
      };

      const catchRethrowRunsFinally = (): void => {
        try {
          log.push('catch-throw:try');
          throw new Error('first');
        } catch (e: any) {
          log.push('catch-throw:catch');
          throw new Error('from-catch:' + e.message);
        } finally {
          log.push('catch-throw:finally');
        }
      };

      const returnExprThrows = (): string => {
        const fail = (): string => {
          throw new Error('expr-boom');
        };
        try {
          log.push('expr-throw:try');
          return fail();
        } finally {
          log.push('expr-throw:finally');
        }
      };

      const nestedArrowReturnDoesNotTriggerOuterFinallyEarly = (): number => {
        try {
          const helper = () => {
            log.push('arrow:inner');
            return 7;
          };
          const got = helper();
          log.push('arrow:after-helper:' + got);
          return got + 1;
        } finally {
          log.push('arrow:finally');
        }
      };

      const finallyOverridesReturn = (): string => {
        try {
          log.push('fin-ret:try');
          return 'initial';
        } finally {
          log.push('fin-ret:finally');
          // eslint-disable-next-line no-unsafe-finally
          return 'override';
        }
      };

      const returnWithPrelude = (): string => {
        const items = [1, 2, 3];
        try {
          log.push('prelude:try');
          return items.map((n) => n * 2).join('-');
        } finally {
          log.push('prelude:finally');
        }
      };

      const v1 = returnEvaluatedBeforeFinally();
      const v2 = bareEarlyReturn();
      const v3 = returnSkipsOwnCatch();
      const v4 = returnFromCatchRunsFinally();

      let catchThrowMsg = '';
      try {
        catchRethrowRunsFinally();
      } catch (e: any) {
        log.push('catch-throw:outer');
        catchThrowMsg = e.message;
      }

      let exprThrowMsg = '';
      try {
        returnExprThrows();
      } catch (e: any) {
        log.push('expr-throw:outer');
        exprThrowMsg = e.message;
      }

      const v5 = nestedArrowReturnDoesNotTriggerOuterFinallyEarly();
      const v6 = finallyOverridesReturn();
      const v7 = returnWithPrelude();

      return {
        trace: log.join(','),
        v1,
        v2IsUndefined: v2 === undefined,
        v3,
        v4,
        catchThrowMsg,
        exprThrowMsg,
        v5,
        v6,
        v7,
      };
    }

    const expected = runTsScenario();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function returnEvaluatedBeforeFinally(log: string[]): number {
  let value = 10;
  try {
    log.push('eval:try');
    return value;
  } finally {
    value = 99;
    log.push('eval:finally:' + value);
  }
}

function bareEarlyReturn(log: string[]): any {
  try {
    log.push('bare:try');
    return;
  } finally {
    log.push('bare:finally');
  }
}

function returnSkipsOwnCatch(log: string[]): string {
  try {
    log.push('try-ret:try');
    return 'from-try';
  } catch {
    log.push('try-ret:catch-BAD');
    return 'from-catch';
  } finally {
    log.push('try-ret:finally');
  }
}

function returnFromCatchRunsFinally(log: string[]): string {
  try {
    log.push('catch-ret:try');
    throw new Error('handled');
  } catch (e: any) {
    log.push('catch-ret:catch:' + (e as Error).message);
    return 'recovered';
  } finally {
    log.push('catch-ret:finally');
  }
}

function catchRethrowRunsFinally(log: string[]): void {
  try {
    log.push('catch-throw:try');
    throw new Error('first');
  } catch (e: any) {
    log.push('catch-throw:catch');
    throw new Error('from-catch:' + (e as Error).message);
  } finally {
    log.push('catch-throw:finally');
  }
}

function returnExprThrows(log: string[]): string {
  const fail = (): string => {
    throw new Error('expr-boom');
  };
  try {
    log.push('expr-throw:try');
    return fail();
  } finally {
    log.push('expr-throw:finally');
  }
}

function nestedArrowReturnDoesNotTriggerOuterFinallyEarly(log: string[]): number {
  try {
    const helper = () => {
      log.push('arrow:inner');
      return 7;
    };
    const got = helper();
    log.push('arrow:after-helper:' + got);
    return got + 1;
  } finally {
    log.push('arrow:finally');
  }
}

function finallyOverridesReturn(log: string[]): string {
  try {
    log.push('fin-ret:try');
    return 'initial';
  } finally {
    log.push('fin-ret:finally');
    return 'override';
  }
}

function returnWithPrelude(log: string[]): string {
  const items = [1, 2, 3];
  try {
    log.push('prelude:try');
    return items.map((n) => n * 2).join('-');
  } finally {
    log.push('prelude:finally');
  }
}

function _main() {
  const log: string[] = [];

  const v1 = returnEvaluatedBeforeFinally(log);
  const v2 = bareEarlyReturn(log);
  const v3 = returnSkipsOwnCatch(log);
  const v4 = returnFromCatchRunsFinally(log);

  let catchThrowMsg = '';
  try {
    catchRethrowRunsFinally(log);
  } catch (e: any) {
    log.push('catch-throw:outer');
    catchThrowMsg = (e as Error).message;
  }

  let exprThrowMsg = '';
  try {
    returnExprThrows(log);
  } catch (e: any) {
    log.push('expr-throw:outer');
    exprThrowMsg = (e as Error).message;
  }

  const v5 = nestedArrowReturnDoesNotTriggerOuterFinallyEarly(log);
  const v6 = finallyOverridesReturn(log);
  const v7 = returnWithPrelude(log);

  ht_return([
    ht_testResult(log.join(','), '${expected.trace}', 'early return and catch throw trace matches TypeScript'),
    ht_testResult(v1, ${expected.v1}, 'return value evaluated before finally mutation'),
    ht_testResult(v2 === undefined, ${expected.v2IsUndefined}, 'bare return returns undefined'),
    ht_testResult(v3, '${expected.v3}', 'return in try skips own catch and runs finally'),
    ht_testResult(v4, '${expected.v4}', 'return in catch runs finally'),
    ht_testResult(catchThrowMsg, '${expected.catchThrowMsg}', 'throw in catch runs finally before propagating'),
    ht_testResult(exprThrowMsg, '${expected.exprThrowMsg}', 'throw in return expression runs finally'),
    ht_testResult(v5, ${expected.v5}, 'nested arrow return does not trigger outer finally prematurely'),
    ht_testResult(v6, '${expected.v6}', 'return in finally overrides return in try'),
    ht_testResult(v7, '${expected.v7}', 'return expression with lowered prelude runs once before finally'),
  ]);
}
`
      ),
    ]);
  });

  it('preserves nested cleanup order on throws, returns, inner catches, and inner finally overrides', async () => {
    function runTsScenario() {
      const log: string[] = [];

      // 1. Nested throw: inner finally then outer finally then outer catch
      let nestedThrowMsg = '';
      try {
        try {
          try {
            log.push('nt:body');
            throw new Error('deep');
          } finally {
            log.push('nt:inner');
          }
        } finally {
          log.push('nt:outer');
        }
      } catch (e: any) {
        log.push('nt:catch');
        nestedThrowMsg = e.message;
      }

      // 2. Nested early return: inner finally then outer finally
      const nestedReturn = (): string => {
        try {
          try {
            log.push('nr:body');
            return 'deep-val';
          } finally {
            log.push('nr:inner');
          }
        } finally {
          log.push('nr:outer');
        }
      };
      const nrVal = nestedReturn();

      // 3. Inner try/catch without finally inside outer try/finally: return bypasses inner catch
      const returnBypassesInnerCatch = (): string => {
        try {
          try {
            log.push('ic:body');
            return 'bypassed';
          } catch {
            log.push('ic:catch-BAD');
            return 'wrong';
          }
        } finally {
          log.push('ic:outer-finally');
        }
      };
      const icVal = returnBypassesInnerCatch();

      // 4. Inner finally throws after inner try returned -> outer catch handles it -> outer finally runs
      const innerFinallyThrowCaughtByOuter = (): string => {
        try {
          try {
            log.push('ift:inner-try');
            return 'ignored';
          } finally {
            log.push('ift:inner-finally');
            // eslint-disable-next-line no-unsafe-finally
            throw new Error('from-inner-finally');
          }
        } catch (e: any) {
          log.push('ift:outer-catch:' + e.message);
          return 'caught-inner-finally';
        } finally {
          log.push('ift:outer-finally');
        }
      };
      const iftVal = innerFinallyThrowCaughtByOuter();

      // 5. Inner finally returns -> outer finally still runs, inner return value preserved
      const innerFinallyReturnWithOuterFinally = (): string => {
        try {
          try {
            log.push('ifr:inner-try');
            return 'first';
          } finally {
            log.push('ifr:inner-finally');
            // eslint-disable-next-line no-unsafe-finally
            return 'second';
          }
        } finally {
          log.push('ifr:outer-finally');
        }
      };
      const ifrVal = innerFinallyReturnWithOuterFinally();

      // 6. Inner try/finally inside outer try/catch (no outer finally): return does not enter outer catch
      const innerFinallyInsideOuterCatchOnly = (): string => {
        try {
          try {
            log.push('oc:inner-try');
            return 'clean';
          } finally {
            log.push('oc:inner-finally');
          }
        } catch {
          log.push('oc:outer-catch-BAD');
          return 'bad';
        }
      };
      const ocVal = innerFinallyInsideOuterCatchOnly();

      // 7. Sequential try/finally in a loop resets error state each iteration
      for (let i = 0; i < 3; i++) {
        try {
          try {
            log.push('loop:' + i);
            if (i === 1) {
              throw new Error('iter-1');
            }
          } finally {
            log.push('loop-fin:' + i);
          }
        } catch (e: any) {
          log.push('loop-catch:' + e.message);
        }
      }

      return {
        trace: log.join(','),
        nestedThrowMsg,
        nrVal,
        icVal,
        iftVal,
        ifrVal,
        ocVal,
      };
    }

    const expected = runTsScenario();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function nestedReturn(log: string[]): string {
  try {
    try {
      log.push('nr:body');
      return 'deep-val';
    } finally {
      log.push('nr:inner');
    }
  } finally {
    log.push('nr:outer');
  }
}

function returnBypassesInnerCatch(log: string[]): string {
  try {
    try {
      log.push('ic:body');
      return 'bypassed';
    } catch {
      log.push('ic:catch-BAD');
      return 'wrong';
    }
  } finally {
    log.push('ic:outer-finally');
  }
}

function innerFinallyThrowCaughtByOuter(log: string[]): string {
  try {
    try {
      log.push('ift:inner-try');
      return 'ignored';
    } finally {
      log.push('ift:inner-finally');
      throw new Error('from-inner-finally');
    }
  } catch (e: any) {
    log.push('ift:outer-catch:' + (e as Error).message);
    return 'caught-inner-finally';
  } finally {
    log.push('ift:outer-finally');
  }
}

function innerFinallyReturnWithOuterFinally(log: string[]): string {
  try {
    try {
      log.push('ifr:inner-try');
      return 'first';
    } finally {
      log.push('ifr:inner-finally');
      return 'second';
    }
  } finally {
    log.push('ifr:outer-finally');
  }
}

function innerFinallyInsideOuterCatchOnly(log: string[]): string {
  try {
    try {
      log.push('oc:inner-try');
      return 'clean';
    } finally {
      log.push('oc:inner-finally');
    }
  } catch {
    log.push('oc:outer-catch-BAD');
    return 'bad';
  }
}

function _main() {
  const log: string[] = [];

  let nestedThrowMsg = '';
  try {
    try {
      try {
        log.push('nt:body');
        throw new Error('deep');
      } finally {
        log.push('nt:inner');
      }
    } finally {
      log.push('nt:outer');
    }
  } catch (e: any) {
    log.push('nt:catch');
    nestedThrowMsg = (e as Error).message;
  }

  const nrVal = nestedReturn(log);
  const icVal = returnBypassesInnerCatch(log);
  const iftVal = innerFinallyThrowCaughtByOuter(log);
  const ifrVal = innerFinallyReturnWithOuterFinally(log);
  const ocVal = innerFinallyInsideOuterCatchOnly(log);

  for (let i = 0; i < 3; i++) {
    try {
      try {
        log.push('loop:' + i);
        if (i === 1) {
          throw new Error('iter-1');
        }
      } finally {
        log.push('loop-fin:' + i);
      }
    } catch (e: any) {
      log.push('loop-catch:' + (e as Error).message);
    }
  }

  ht_return([
    ht_testResult(log.join(','), '${expected.trace}', 'nested cleanup order matches TypeScript'),
    ht_testResult(nestedThrowMsg, '${expected.nestedThrowMsg}', 'nested throw reaches outer catch'),
    ht_testResult(nrVal, '${expected.nrVal}', 'nested return value preserved'),
    ht_testResult(icVal, '${expected.icVal}', 'early return bypasses inner catch'),
    ht_testResult(iftVal, '${expected.iftVal}', 'inner finally throw caught by outer catch'),
    ht_testResult(ifrVal, '${expected.ifrVal}', 'inner finally return preserved across outer finally'),
    ht_testResult(ocVal, '${expected.ocVal}', 'inner finally inside outer catch-only returns cleanly'),
  ]);
}
`
      ),
    ]);
  });

  it('keeps synchronous try/finally working inside opt-in async functions without await in try/finally', async () => {
    const events: string[] = [];
    async function tsFastAsync(shouldThrow: boolean): Promise<string> {
      try {
        events.push('fast:try:' + shouldThrow);
        if (shouldThrow) {
          throw new Error('fast-boom');
        }
        return 'fast-ok';
      } finally {
        events.push('fast:finally:' + shouldThrow);
      }
    }

    async function tsAwaitingAsync(shouldThrow: boolean): Promise<string> {
      const prefix = await Promise.resolve('await');
      try {
        events.push('lowered:try:' + shouldThrow);
        if (shouldThrow) {
          throw new Error('lowered-boom');
        }
        return prefix + ':ok';
      } finally {
        events.push('lowered:finally:' + shouldThrow);
      }
    }

    const okVal = await tsFastAsync(false);
    let errMsg = '';
    try {
      await tsFastAsync(true);
    } catch (e: any) {
      errMsg = e.message;
    }
    const loweredOkVal = await tsAwaitingAsync(false);
    let loweredErrMsg = '';
    try {
      await tsAwaitingAsync(true);
    } catch (e: any) {
      loweredErrMsg = e.message;
    }
    const expectedTrace = events.join(',');

    await transpileAndRunBrs(
      [
        getPromisesStubFile(),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
async function fastAsync(shouldThrow: boolean, events: string[]): Promise<string> {
  try {
    events.push('fast:try:' + shouldThrow);
    if (shouldThrow) {
      throw new Error('fast-boom');
    }
    return 'fast-ok';
  } finally {
    events.push('fast:finally:' + shouldThrow);
  }
}

async function resolvePrefix(): Promise<string> {
  return 'await';
}

async function awaitingAsync(shouldThrow: boolean, events: string[]): Promise<string> {
  const prefix = await resolvePrefix();
  try {
    events.push('lowered:try:' + shouldThrow);
    if (shouldThrow) {
      throw new Error('lowered-boom');
    }
    return prefix + ':ok';
  } finally {
    events.push('lowered:finally:' + shouldThrow);
  }
}

function _main() {
  const events: string[] = [];
  let okVal = '';
  let errMsg = '';
  let loweredOkVal = '';
  let loweredErrMsg = '';

  fastAsync(false, events).then((v: any) => {
    okVal = v;
  });
  fastAsync(true, events).then(undefined, (e: Error) => {
    errMsg = e.message;
  });
  ht_asyncDrain();

  awaitingAsync(false, events).then((v: any) => {
    loweredOkVal = v;
  });
  ht_asyncDrain();

  awaitingAsync(true, events).then(undefined, (e: Error) => {
    loweredErrMsg = e.message;
  });
  ht_asyncDrain();

  ht_return([
    ht_testResult(events.join(','), '${expectedTrace}', 'async sync finally trace matches TypeScript'),
    ht_testResult(okVal, '${okVal}', 'fast-path async early return resolves with value'),
    ht_testResult(errMsg, '${errMsg}', 'fast-path async throw rejects after finally'),
    ht_testResult(loweredOkVal, '${loweredOkVal}', 'lowered async sync finally early return resolves with value'),
    ht_testResult(loweredErrMsg, '${loweredErrMsg}', 'lowered async sync finally throw rejects after finally'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { transpileOptions: { enableAsyncAwait: true } }
    );
  });
});

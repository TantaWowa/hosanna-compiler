# Async/await on Roku

Async/await is experimental and disabled by default. Enable it with
`transpileOptions.enableAsyncAwait`. The supported grammar and runtime limits
are listed below. Code between awaits runs synchronously and can block its
BrightScript interpreter.

In ESLint, scope `'@hosanna-eslint/no-await-expression': ['error', { enableAsyncAwait: true }]`
to the same files. The rule defaults to disabled async syntax independently of HSC.

## Example

```ts
onMount(async () => {
  const res = await fetch(url);
  setContent(JSON.parse(await res.text()));
});
```

The application supplies `onMount`, `fetch` and `setContent`. The compiler
only schedules the callback. Expression bodies such as
`const decode = async (res: Reply) => JSON.parse(await res.text());`
return the call result through a promise. Each invocation keeps its own
parameters and locals, even when the caller reuses the callback.

Ordinary calls can nest. HSC selects the receiver and callable before the
arguments, evaluates each argument once from left to right and resumes with
the same receiver. A rejected argument skips later arguments and the call.
An enclosing `try/catch` can handle it. Otherwise the returned promise rejects.

## Scheduled semantics

With the flag on, a compiled async function begins synchronously and runs to its first `await`. Every `await` then suspends and queues a continuation: this includes plain values, fulfilled promises, rejected promises, and pending promises. There is no inline resolver continuation.

Each BrightScript interpreter owns its scheduler. Queued work shares a zero-delay, non-repeating `TimerService` timer. The timer drains the FIFO queue iteratively, including work added during the drain, and leaves no repeating idle timer. `hs_async_drain()` is also exposed for deterministic tests and unusual hosts. This keeps SceneGraph and Task interpreter queues separate. Ordinary promises can independently opt into the same scheduler with [`deferPromiseCallbacks`](deferred-promises.md), without enabling `await`.

On the validated Roku host, the calling function returned before any await continuation (`main-start > caller-returned > plain:7`). A pending resolver logged `resolver-before > resolver-after > pending:9`, proving the resolver's synchronous stack completed before the step function resumed. The resumed step can run at a later scheduler checkpoint in the same `TimerService` tick, analogous to JavaScript running microtasks after the current callback; it does not run inside `resolve()`.

Async-result promises use one observer FIFO for `then`/`catch`/`finally` reactions, direct awaiters, and internal adoption. Settlement queues observers in registration order, so mixed reaction/awaiter work remains FIFO. Unhandled-rejection checks are disabled unless the host explicitly sets `GetGlobalAA().__hsAsyncDebug = true`; when enabled, the check is queued after rejection rather than reported inline. An application-created `HsPromise.then` remains synchronous unless `deferPromiseCallbacks` is enabled; awaiting a legacy promise bridges its callbacks into the async queue.

Legacy `HsPromise` values can represent states that native JavaScript Promises cannot, because their resolver stores another promise without adopting it. Await assimilation tracks that legacy chain across pending settlements: a self-resolution or multi-promise cycle queues a `TypeError` rejection instead of looping inside the interpreter. The scheduler also revalidates its retained timer against Hosanna `TimerService`; after `clearTimers()` or a service replacement, the next async enqueue installs a live pump and drains work queued on both sides of the reset.

Arbitrary third-party thenables, cross-thread promise objects, and browser-style event-loop integration are unsupported.

Code within one continuation runs synchronously until it returns or reaches the next supported `await`. A long continuation therefore blocks that BrightScript interpreter and can delay rendering or other timer work. `await` is the yield boundary; the generated step function does not poll, sleep, or keep executing past it.

## What works

**Core grammar**

- Async arrows with block or expression bodies, lexical `this` and captured callbacks
- Flat object destructured parameters on async functions, arrows and methods (including aliases and defaults)
- Flat object and array bindings in a single `const` or `let` declaration initialized by `await`
- Awaited arguments in ordinary calls and elements in ordinary array literals, including `combine(await first(), parse(await second()))` and `done([1, await load(), 3])` (excluding spread and iterators)
- `await e;` · `const x = await e;` · `x = await e;` · `this.x = await e;` · `return await e;`
- `if` and `else if` with awaits in the tests or branches, including early returns
- Await in a ternary test or either arm, and on either side of `&&`, `||` and `??`
- `try/catch/finally` with awaits in any block, including nested cleanup, rethrows and sibling `catch (e)` blocks
- Sequential awaits in the bodies of `while`, counted `for` and `for-of` loops in ordinary async functions
- Finite async page producers (`async function*` module functions and instance methods with `yield`, `await`, `if/else`, `try/catch/finally`, `for-of`, `while`, and `do-while`) and lazy `for await (const item of pages)` consumers over `AsyncIterable` / `AsyncGenerator` values, including early exit cleanup via `.return()` without requesting later pages
- Async class methods (with `this`, field writes, inheritance, `super` chains A→B→C) and module functions (including same-named functions in different modules)
- Async functions with no awaits return a promise; local mutation and supported closure capture survive scheduler boundaries

**Destructuring an awaited result**

```ts
const { data: items, error = 'none' } = await fetchData();
const [first, second] = await Promise.all([loadFirst(), loadSecond()]);
await save(items);
show(first, second, error);
```

Each source runs once. After the await resumes, HSC reads the fields or
array elements in order. The bindings remain available across later awaits
and in closures. A rejection skips the bindings and their defaults and
reaches the enclosing `catch` or rejects the async result.

Object keys can be identifiers, strings or numbers. Use `data: items` to
rename a field and `[first, , third]` to skip an array element. Array
bindings require arrays. A missing field or element is `undefined` in
TypeScript and `invalid` in BrightScript. A synchronous default runs only
for that value and may use an earlier binding. It preserves `0`, `false`
and `''`.

**Conditions and short-circuit guards**

Guards can nest in supported expressions, including call arguments, array
elements and returns. Each test or left operand runs once. Only the selected
branch runs, and only an `await` reached on that path suspends.

```ts
if (await isReady()) {
  use(await read());
} else if (await canRetry()) {
  await retry();
}

const label = (await isReady()) ? await title() : 'Waiting';
const value = cached ?? await read();
ready && use(await read());
```

`&&` and `||` return the selected operand. For example, `name || await title()`
reads a title when `name` is empty. The `??` operator keeps `''`, `0` and
`false` and evaluates its right operand only for a nullish value. A rejected
test goes to the enclosing `catch` or rejects the async result without running
either arm.

**Promises and integration**

- Awaiting `HsPromise` values, other async functions, plain values, and the existing `Promise.all / race / resolve / reject` remap
- Returned promises are adopted; rejected awaits route through the static catch-region table; sync throws reject the async result
- Pending promises suspend state machines, including stacked machines and reverse-order settlement
- Async function pointers, function values, interface/dynamic dispatch, conditional compilation, comments, `@node` classes, and the flag-specific spread/arity compatibility paths are covered by the async suite

## Polling and retrying

Keep the loop test synchronous. Await each operation in the body so the next
iteration starts only after the previous one settles.

```ts
async function poll(limit: number, ready: () => Promise<boolean>) {
  for (let attempt = 0; attempt < limit; attempt++) {
    const done = await ready();
    if (done) return true;
  }
  return false;
}
```

Use a simple `let` binding for the counter or assign to an existing local.
After `continue`, a counted loop runs its update once before testing again.
A `while` loop goes straight to its test. A `break`, `return` or uncaught
error skips the update. Any `finally` blocks crossed by a jump finish first,
including awaited cleanup.

## Awaiting cleanup

Async functions, instance methods and arrows can wait for cleanup before
settling their result.

```ts
async function readAndClose() {
  try {
    return await load();
  } finally {
    await cleanup();
  }
}
```

Here `cleanup()` runs once after `load()` finishes, even if it throws or
rejects. A successful cleanup preserves the original result or error.
A throw, rejected await or explicit return in `finally` replaces it.
Nested finalizers run from the inside out. With `return load()`, cleanup
starts as soon as `load()` returns its promise.

## Unsupported forms

| Shape | Diagnostic | Workaround it suggests |
|---|---|---|
| Await in a `while` test or a counted `for` initializer, test or update in an ordinary async function | HS-1151 | Await the initial value before the loop or await inside the body and use `break` to stop |
| Await in `for-in` or in `do-while` outside async generators | HS-1151 | Use a `while` or `for-of` loop |
| A counted `for` that suspends in an async generator | HS-1151 | Use `while` with a synchronous test |
| `for await` over a non-`AsyncIterable` | HS-1151 | Use `for-of` for arrays or an async generator for `for await` |
| Await in `switch` | HS-1152 | Use `if/else` or await the selector before the switch |
| Synchronous `function*` generator or `async function*` with async disabled | HS-1141 | Use an `async function*` with `transpileOptions.enableAsyncAwait` enabled, or collect items explicitly |
| `yield*` delegation in an async generator | HS-1155 | Yield each item explicitly with `yield` |
| Await in an optional call argument | HS-1150 | `if (callback) { callback(await read()); }` |
| Await inside arithmetic, comparisons, unary operators, a receiver, a spread call, an array spread or a statement with multiple declarators | HS-1150 | Keep the await inside the selected branch and use a temporary, e.g. `const value = await read(); return value + 1;` |
| `async function () { … }` expression | HS-1154 | Use an async arrow or declare `async function load() { return await read(); }` at module scope and pass `onMount(load)` |
| Reassigned local captured across an async arrow | HS-1155 | Keep the shared value on a `const` object and update its property |
| Nested patterns, rest elements, computed keys or destructured locals without a direct `await` initializer in a suspending function | HS-1155 | Await the result in a temporary and read its properties or elements |
| Await in a binding default | HS-1150 | Use `let { value } = await read();` followed by `if (value === undefined) value = await fallback();` |
| Array, nested, rest or computed destructured parameters, destructured catches or loop headers, and rest parameters in a suspending function | HS-1155 | Use a flat object parameter (`{ value }`), or accept one object or array and read its properties |
| Shadowing, nested `var`, `__hs*` names or `roLongInteger` in async state | HS-1155 | Rename locals, declare them at function scope or compute in a synchronous helper |
| Static async methods or nested function declarations | HS-1155 / HS-1035 | Move the function to module scope |
| More than 200 state-machine blocks | HS-1156 | Split the function |

For sequential work over an array of numbers, let `load(item)` return a promise of a number.

```ts
let chain = Promise.resolve(0);
for (const item of items) {
  chain = chain.then(() => load(item));
}
await chain;
```

Closures capture local values. Use `const state = { count: 0 };` and read
`state.count` after an await to observe updates through the same object.

With the flag **off**, every `await` reports HS-1032. An async function, method or arrow with no awaits of its own reports HS-1032 at `async`. Older builds could emit a plain value and break callers using `.then()`. Enable `transpileOptions.enableAsyncAwait` to preserve the promise and turn synchronous throws into rejections. To keep the flag off, remove `async` and return a promise explicitly, for example `function getLabel() { return Promise.resolve("ok"); }`. Use `read().then(value => use(value))` for an awaited result.

The runtime is removed from the production bridge payload when `deferPromiseCallbacks` is also off. The legacy pointer resolver, spread, arity, and comment-emission paths stay intact.

## Performance and device validation

The current benchmark measures enqueue-plus-drain work for `sync-call`, `fast1-enqueue+drain`, `tail1-enqueue+drain`, `sm1-enqueue+drain`, `sm2-enqueue+drain`, `then2-enqueue+drain`, `syncLocals-call`, and `smLocals-enqueue+drain`; its correctness checksum is **53500**. `tail1` is scheduled state-machine behavior, not a fast path. Its brs-engine timings are useful for regression context only, not device release decisions.

Measurements collected on 22 July 2026 used a Roku Ultra 4850X running Roku OS
15.2.4. Three runs of the enqueue-plus-`hs_async_drain()` workload passed checksum
53500. Median device cost was:

| Tier | Run ms | Median µs/op | vs `sync-call` |
|---|---:|---:|---:|
| `sync-call` | 76, 65, 65 | 3.25 | 1.0x |
| `fast1-enqueue+drain` | 69, 68, 68 | 272 | 83.7x |
| `tail1-enqueue+drain` | 115, 114, 114 | 456 | 140.3x |
| `sm1-enqueue+drain` | 115, 115, 115 | 460 | 141.5x |
| `sm2-enqueue+drain` | 153, 153, 155 | 612 | 188.3x |
| `then2-enqueue+drain` | 152, 151, 150 | 604 | 185.8x |
| `syncLocals-call` | 1, 1, 2 | 4 | 1.2x |
| `smLocals-enqueue+drain` | 97, 95, 95 | 380 | 116.9x |

The `sm2` workload was about 1.3% slower than the two-step `.then` workload at the median. These figures measure batch enqueue-plus-drain work; they do not measure browser Promise latency.

Tail `return await` follows the same scheduling contract as every other await. It queues its continuation.

## Operating limits

- These device measurements cover one Ultra model and a short benchmark. Measure the target device and application workload before relying on these costs.
- Scheduled operations cost hundreds of microseconds in this benchmark. Avoid per-frame hot paths.
- Legacy `HsPromise.then` callbacks remain synchronous unless `deferPromiseCallbacks` is enabled. Awaiting a legacy promise queues its continuation.
- Arbitrary thenables, cross-interpreter promise objects, and browser event-loop integration are unsupported.
- Unhandled rejection reporting is disabled unless the host enables `GetGlobalAA().__hsAsyncDebug`. Verify debug reporting in the target host before relying on it.
- The host must provide a ticking `TimerService` with `setTimer`. An `isTimerActive` method or `timers` associative array enables timer-liveness checks. Unusual hosts can call `hs_async_drain()` at a safe checkpoint.

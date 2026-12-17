# Deferred promise callbacks

Enable `transpileOptions.deferPromiseCallbacks` to queue ordinary `HsPromise`
callbacks and the compiler's `Promise` remapping. It defaults to `false` to
preserve existing applications' synchronous callback behavior. This option is
independent of `enableAsyncAwait`; leave that option disabled for applications
that do not permit `await`.

```json
{
  "transpileOptions": {
    "deferPromiseCallbacks": true,
    "enableAsyncAwait": false
  }
}
```

The compiler emits the existing queued promise runtime for `HsPromise`'s
`resolve`, `reject` and `then` methods and initializes its observer state before
the constructor's executor runs. Constructors remain synchronous. Existing
static methods, `catch`, `finally` and subclasses use those queued methods.
Application source and the installed framework need no scheduling workaround.

Each BrightScript interpreter owns one FIFO. The first queued reaction schedules
one zero-delay, non-repeating TimerService timer. Further reactions share that
wake-up; reactions queued while draining run iteratively in the same drain.
There is no timer per callback, no array shifting and no repeating idle timer.
Processed queue entries release their references. The drain rejects reentry.

This makes `Promise.resolve().then(a).then(b).then(c); log(foo)` log `foo`
first. Sibling handlers retain registration order; nested handlers join the end
of the queue. Settling a pending promise never invokes its handlers inline.
Returned promises are adopted, thrown handlers reject their child, and the first
resolver call wins. Self-resolution rejects instead of recursively settling.

TimerService must be registered and ticking in that interpreter. If timers are
cleared or the service is replaced, the next enqueue restores the drain timer.
Queues and promises cannot be transferred between SceneGraph interpreters.
TimerService provides the host checkpoint; this does not claim browser event-loop
or rendering-order equivalence, nor full ECMAScript Promise API conformance.
Existing framework static-method and `finally` contracts remain in place.

Directed tests live in `src/tests/sanity/deferred-promises.test.ts`. They execute
compiled BrightScript, including a 2,000-link chain, one-shot timer coalescing,
FIFO/reentry, failures, adoption, subclasses, and the legacy option-off path.
The async scheduler and flag-boundary suites cover the shared runtime and prove
that this option does not enable `await` syntax.

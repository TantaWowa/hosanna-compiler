// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const __hsAsyncFpBrand: unique symbol;
// Non-identity alias (T & brand) so `aliasSymbol` stays `AsyncFunctionPointer` for the transpiler; `T` is still checked for callers.
declare type AsyncFunctionPointer<T extends (...args: any[]) => any = (...args: any[]) => any> = T & {
  readonly [__hsAsyncFpBrand]?: never;
};
declare function hs_native_roku(text: string): void;
declare function hs_native_log(...args: any): void;
declare function hs_observe(target: any, field: string, callback: Function): void;
declare function hs_unobserve(target: any, field: string, observerKey?: string | undefined): void;
declare function hs_resolveAsyncFunctionPointer<T extends (...args: any[]) => any>(ptr: AsyncFunctionPointer<T>): T;
declare function hs_getClassByName(className: string): any;
declare function hs_isFunction(value: any): boolean;
interface Console {
  /** Hosanna: forwarded to Roku `hs_console_remote` when `transpileOptions.remoteLogging` is true. */
  remote(...args: any[]): void;
  transpileError(
    description: string,
    sourceCode: string,
        transpiledCode?: string,
        workaround?: string
    ): void;
}
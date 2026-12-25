/**
 * Shared utilities for Date → HsDate remapping
 */

/**
 * Set of static methods that are supported on HsDate.
 * These will be converted with a warning diagnostic.
 * Any other static method will emit an error.
 */
export const HSDATE_SUPPORTED_STATIC_METHODS = new Set([
  'sharedDate',
  'SetLocale',
  'GetLocale',
  'now',
  'parse',
  'UTC',
  'fromISOString',
  'fromTimestamp'
]);

/**
 * Date instance methods supported on HsDate (and Date).
 * ObjectInstanceExpressionHandler should NOT emit ObjectFunctionNotSupported for these
 * when the receiver type is Date or HsDate.
 */
export const HSDATE_SUPPORTED_INSTANCE_METHODS = new Set([
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
  'getTime',
  'getFullYear',
  'getMonth',
  'getDate',
  'getHours',
  'getMinutes',
  'getSeconds',
  'getMilliseconds',
  'toISOString',
  'valueOf'
]);

/**
 * Shared utilities for Promise → HsPromise remapping
 */

import { HSPROMISE_SUPPORTED_STATIC_METHODS as HSPROMISE_STATIC_NAMES } from '@tantawowa/hosanna-supported-apis';

/**
 * Set of static methods that are supported on HsPromise.
 * These will be converted with a warning diagnostic.
 * Any other static method will emit an error.
 */
export const HSPROMISE_SUPPORTED_STATIC_METHODS = new Set<string>(HSPROMISE_STATIC_NAMES);

export const BUILD_DATE: string = 'source';
// Resolve from this package, including when hsc runs from another project.
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const VERSION: string = require('../package.json').version;

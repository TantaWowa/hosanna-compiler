import * as path from 'path';

/** Resolve diagnostic paths from the project root, with optional absolute output. */
export function sanitizeDisplayPath(
  filePath: string,
  cwd = process.cwd(),
  emitFullPaths = false,
  relativeBase = cwd
): string {
  if (!filePath || filePath === '__project' || /^<.*>$/.test(filePath)) {
    return filePath;
  }

  const absolutePath = path.isAbsolute(filePath)
    ? path.normalize(filePath)
    : path.resolve(relativeBase, filePath);
  if (emitFullPaths) {
    return absolutePath;
  }

  const displayPath = path.relative(path.resolve(cwd), absolutePath) || path.basename(absolutePath);
  return displayPath.split(path.sep).join(path.posix.sep);
}

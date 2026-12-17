import { describe, expect, it, vi } from 'vitest';
import { ProgramBuilder } from '../ProgramBuilder.js';

vi.mock('../ProgramBuilder.js', () => ({ ProgramBuilder: vi.fn() }));

describe('sanity: compiler updates', () => {
  it('handles --update without compiling a project or contacting a service', async () => {
    const originalArgv = process.argv;
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`Unexpected CLI exit: ${code}`);
    });
    process.argv = [process.execPath, 'hsc', '--update'];
    try {
      await import('../cli.js');
      expect(log).toHaveBeenCalledWith(expect.stringContaining('npm install --save-dev --save-exact @tantawowa/hsc@latest'));
      expect(log).toHaveBeenCalledWith(expect.stringContaining('hst compiler:install <version>'));
      expect(fetch).not.toHaveBeenCalled();
      expect(ProgramBuilder).not.toHaveBeenCalled();
      expect(exit).not.toHaveBeenCalled();
    } finally {
      process.argv = originalArgv;
      log.mockRestore();
      fetch.mockRestore();
      exit.mockRestore();
    }
  });
});

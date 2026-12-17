import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Test real-world regex patterns from actual codebase usage
 * to ensure our changes don't break existing code
 */
describe('Real-world regex patterns compatibility', async () => {

  it('URI pattern from HLS manifest parsing', async () => {
    // Pattern: line.match(/URI="([^"]+)"/)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = '#EXT-X-IMAGE-STREAM-INF URI="test.jpg"';
          const uriMatch = line.match(/URI="([^"]+)"/);
          ht_return([
            ht_testResult(uriMatch !== null, true),
            ht_testResult(uriMatch[0], 'URI="test.jpg"'),
            ht_testResult(uriMatch[1], 'test.jpg')
          ]);
        }
      `)
    ]);
  });

  it('BANDWIDTH pattern from HLS manifest parsing', async () => {
    // Pattern: line.match(/BANDWIDTH=(\d+)/)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = 'BANDWIDTH=123456';
          const bandwidthMatch = line.match(/BANDWIDTH=(\\d+)/);
          ht_return([
            ht_testResult(bandwidthMatch !== null, true),
            ht_testResult(bandwidthMatch[0], 'BANDWIDTH=123456'),
            ht_testResult(bandwidthMatch[1], '123456')
          ]);
        }
      `)
    ]);
  });

  it('RESOLUTION pattern from HLS manifest parsing', async () => {
    // Pattern: line.match(/RESOLUTION=(\d+x\d+)/)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = 'RESOLUTION=1920x1080';
          const resolutionMatch = line.match(/RESOLUTION=(\\d+x\\d+)/);
          ht_return([
            ht_testResult(resolutionMatch !== null, true),
            ht_testResult(resolutionMatch[0], 'RESOLUTION=1920x1080'),
            ht_testResult(resolutionMatch[1], '1920x1080')
          ]);
        }
      `)
    ]);
  });

  it('HTTP pattern string creation - verify string can be created correctly', async () => {
    // Test that the string pattern can be created and passed correctly in BrightScript
    // without any regex code - just string creation
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const patternStr = "https?:\\\\/\\\\/[^\\\\s\\"'<>]+?";
          const patternSource = 'jpg';
          const fullPattern = patternStr + patternSource;
          ht_return([
            ht_testResult(patternStr.length > 0, true),
            ht_testResult(patternSource.length > 0, true),
            ht_testResult(fullPattern.length > 0, true),
            ht_testResult(fullPattern.indexOf('https') >= 0, true),
            ht_testResult(fullPattern.indexOf('jpg') >= 0, true)
          ]);
        }
      `)
    ]);
  });

  it('HTTP pattern extraction', async () => {
    // Pattern: s.match(new RegExp(\`https?:\\/\\/[^\\s"'<>]+?${pattern.source}\`, pattern.flags))
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const s = 'https://example.com/image.jpg';
          const pattern = /jpg/;
          const res = s.match(new RegExp(\`https?:\\\\/\\\\/[^\\\\s"'<>]+?\${pattern.source}\`, pattern.flags));
          ht_return([
            ht_testResult(res !== null, true),
            ht_testResult(res[0], 'https://example.com/image.jpg')
          ]);
        }
      `)
    ]);
  });

  it('VTT time pattern parsing', async () => {
    // Pattern: line.match(/^(\d{2}:\d{2}(?::\d{2})?\.\d{3}) --> (\d{2}:\d{2}(?::\d{2})?\.\d{3})$/)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = '00:00:01.234 --> 00:00:02.345';
          const timeMatch = line.match(/^(\\d{2}:\\d{2}(?::\\d{2})?\\.\\d{3}) --> (\\d{2}:\\d{2}(?::\\d{2})?\\.\\d{3})$/);
          ht_return([
            ht_testResult(timeMatch !== null, true),
            ht_testResult(timeMatch[0], '00:00:01.234 --> 00:00:02.345'),
            ht_testResult(timeMatch[1], '00:00:01.234'),
            ht_testResult(timeMatch[2], '00:00:02.345')
          ]);
        }
      `)
    ]);
  });

  it('VTT xywh pattern parsing', async () => {
    // Pattern: fragment?.match(/xywh=(\d+),(\d+),(\d+),(\d+)/)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const fragment = '#xywh=10,20,30,40';
          const xywhMatch = fragment.match(/xywh=(\\d+),(\\d+),(\\d+),(\\d+)/);
          ht_return([
            ht_testResult(xywhMatch !== null, true),
            ht_testResult(xywhMatch[0], 'xywh=10,20,30,40'),
            ht_testResult(xywhMatch[1], '10'),
            ht_testResult(xywhMatch[2], '20'),
            ht_testResult(xywhMatch[3], '30'),
            ht_testResult(xywhMatch[4], '40')
          ]);
        }
      `)
    ]);
  });

  it('Complete HLS manifest parsing scenario', async () => {
    // Simulates the actual parsing logic
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = '#EXT-X-IMAGE-STREAM-INF URI="thumb.jpg" BANDWIDTH=50000 RESOLUTION=320x180';
          const uriMatch = line.match(/URI="([^"]+)"/);
          const bandwidthMatch = line.match(/BANDWIDTH=(\\d+)/);
          const resolutionMatch = line.match(/RESOLUTION=(\\d+x\\d+)/);

          ht_return([
            ht_testResult(uriMatch !== null, true),
            ht_testResult(uriMatch[1], 'thumb.jpg'),
            ht_testResult(bandwidthMatch !== null, true),
            ht_testResult(bandwidthMatch[1], '50000'),
            ht_testResult(resolutionMatch !== null, true),
            ht_testResult(resolutionMatch[1], '320x180')
          ]);
        }
      `)
    ]);
  });

  it('Complete VTT parsing scenario', async () => {
    // Simulates the actual VTT parsing logic
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const line = '00:00:01.234 --> 00:00:02.345';
          const imageLine = 'thumb.jpg#xywh=10,20,30,40';

          const timeMatch = line.match(/^(\\d{2}:\\d{2}(?::\\d{2})?\\.\\d{3}) --> (\\d{2}:\\d{2}(?::\\d{2})?\\.\\d{3})$/);
          const [imagePath, fragment] = imageLine.split('#');
          const xywhMatch = fragment.match(/xywh=(\\d+),(\\d+),(\\d+),(\\d+)/);

          ht_return([
            ht_testResult(timeMatch !== null, true),
            ht_testResult(timeMatch[1], '00:00:01.234'),
            ht_testResult(timeMatch[2], '00:00:02.345'),
            ht_testResult(imagePath, 'thumb.jpg'),
            ht_testResult(xywhMatch !== null, true),
            ht_testResult(xywhMatch[1], '10'),
            ht_testResult(xywhMatch[2], '20'),
            ht_testResult(xywhMatch[3], '30'),
            ht_testResult(xywhMatch[4], '40')
          ]);
        }
      `)
    ]);
  });

  // ========== Global replace() patterns ==========

  it('Remove commas from price strings (RokuPlatformStore.ts)', async () => {
    // Pattern: rawValue.replace(/,/g, '')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const rawValue = '1,234.56';
          const value = rawValue.replace(/,/g, '');
          ht_return([
            ht_testResult(value, '1234.56')
          ]);
        }
      `)
    ]);
  });

  it('Base64 to URL-safe: replace + with - (hs-crypto.ts)', async () => {
    // Pattern: encoded.replace(/\\+/g, '-')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const encoded = 'a+b/c+d';
          const result = encoded.replace(/\\+/g, '-');
          ht_return([
            ht_testResult(result, 'a-b/c-d')
          ]);
        }
      `)
    ]);
  });

  it('Base64 to URL-safe: replace / with _ (hs-crypto.ts)', async () => {
    // Pattern: encoded.replace(/\\//g, '_')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const encoded = 'a+b/c+d/e';
          const result = encoded.replace(/\\//g, '_');
          ht_return([
            ht_testResult(result, 'a+b_c+d_e')
          ]);
        }
      `)
    ]);
  });

  it('Base64 to URL-safe: remove trailing = (hs-crypto.ts)', async () => {
    // Pattern: encoded.replace(/=+$/, '')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const encoded1 = 'a+b/c==';
          const encoded2 = 'a+b/c=';
          const encoded3 = 'a+b/c';
          const result1 = encoded1.replace(/=+$/, '');
          const result2 = encoded2.replace(/=+$/, '');
          const result3 = encoded3.replace(/=+$/, '');
          ht_return([
            ht_testResult(result1, 'a+b/c'),
            ht_testResult(result2, 'a+b/c'),
            ht_testResult(result3, 'a+b/c')
          ]);
        }
      `)
    ]);
  });

  it('URL-safe base64 to standard: replace - with + (hs-crypto.ts)', async () => {
    // Pattern: padded.replace(/-/g, '+')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const padded = 'a-b_c-d';
          const result = padded.replace(/-/g, '+');
          ht_return([
            ht_testResult(result, 'a+b_c+d')
          ]);
        }
      `)
    ]);
  });

  it('URL-safe base64 to standard: replace _ with / (hs-crypto.ts)', async () => {
    // Pattern: padded.replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const padded = 'a+b_c+d_e';
          const result = padded.replace(/_/g, '/');
          ht_return([
            ht_testResult(result, 'a+b/c+d/e')
          ]);
        }
      `)
    ]);
  });

  it('Complete base64 URL encoding flow (hs-crypto.ts)', async () => {
    // Simulates: encoded.replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const encoded = 'a+b/c==';
          const urlSafe = encoded.replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
          ht_return([
            ht_testResult(urlSafe, 'a-b_c')
          ]);
        }
      `)
    ]);
  });

  it('Complete base64 URL decoding flow (hs-crypto.ts)', async () => {
    // Simulates: padded.replace(/-/g, '+').replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const urlSafe = 'a-b_c-d_e';
          const standard = urlSafe.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(standard, 'a+b/c+d/e')
          ]);
        }
      `)
    ]);
  });

  it('JWT payload decoding (hs-crypto.ts)', async () => {
    // Pattern: segments[1].replace(/-/g, "+").replace(/_/g, "/")
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const segments = ['header', 'a-b_c-d', 'signature'];
          const payload = segments[1].replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(payload, 'a+b/c+d')
          ]);
        }
      `)
    ]);
  });

  it('Base64 URL decoding in byte-utils.ts (base64ToArrayBuffer pattern)', async () => {
    // Pattern from byte-utils.ts line 22: const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ-'; // URL-safe base64
          const standard = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(standard, 'SGVsbG8gV29ybGQ+')
          ]);
        }
      `)
    ]);
  });

  it('Base64 URL decoding in byte-utils.ts (base64ToBytes pattern)', async () => {
    // Pattern from byte-utils.ts line 32: const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ_'; // URL-safe base64 with underscore
          const standard = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(standard, 'SGVsbG8gV29ybGQ/')
          ]);
        }
      `)
    ]);
  });

  it('Base64 URL decoding in byte-utils.ts (combined hyphens and underscores)', async () => {
    // Pattern: b64.replace(/-/g, '+').replace(/_/g, '/')
    // Tests the exact pattern used in both base64ToArrayBuffer and base64ToBytes
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ-VGVzdA_'; // URL-safe base64 with both - and _
          const standard = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(standard, 'SGVsbG8gV29ybGQ+VGVzdA/')
          ]);
        }
      `)
    ]);
  });

  it('Multiple global replacements in sequence', async () => {
    // Tests that multiple global replacements work correctly
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const str = 'a+b/c-d_e=f';
          const result1 = str.replace(/\\+/g, '-').replace(/\\//g, '_').replace(/-/g, 'x').replace(/_/g, 'y');
          ht_return([
            ht_testResult(result1, 'axbycxdye=f')
          ]);
        }
      `)
    ]);
  });
});


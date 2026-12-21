import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Uint8Array', async () => {
  describe('Constructor', async () => {
    it('new Uint8Array(length) creates zero-filled array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(10);
            ht_return([
              ht_testResult(arr.length, 10, 'length'),
              ht_testResult(arr[0], 0, 'first element'),
              ht_testResult(arr[9], 0, 'last element')
            ]);
          }`)
      ]);
    });

    it('new Uint8Array(array) copies array elements', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([1, 2, 3, 255, 256]);
            ht_return([
              ht_testResult(arr.length, 5, 'length'),
              ht_testResult(arr[0], 1, 'element 0'),
              ht_testResult(arr[1], 2, 'element 1'),
              ht_testResult(arr[2], 3, 'element 2'),
              ht_testResult(arr[3], 255, 'element 3 (255)'),
              ht_testResult(arr[4], 0, 'element 4 (256 masked to 0)')
            ]);
          }`)
      ]);
    });

    it('new Uint8Array(roByteArray) copies byte array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const original = CreateObject("roByteArray");
            original.Push(10);
            original.Push(20);
            original.Push(30);
            const arr = new Uint8Array(original as any);
            ht_return([
              ht_testResult(arr.length, 3, 'length'),
              ht_testResult(arr[0], 10, 'element 0'),
              ht_testResult(arr[1], 20, 'element 1'),
              ht_testResult(arr[2], 30, 'element 2')
            ]);
          }`)
      ]);
    });

    it('new Uint8Array() creates empty array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array();
            ht_return([
              ht_testResult(arr.length, 0, 'empty length')
            ]);
          }`)
      ]);
    });
  });

  describe('Static Methods', async () => {
    it('Uint8Array.from(array) creates from array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = Uint8Array.from([5, 10, 15]);
            ht_return([
              ht_testResult(arr.length, 3, 'length'),
              ht_testResult(arr[0], 5, 'element 0'),
              ht_testResult(arr[1], 10, 'element 1'),
              ht_testResult(arr[2], 15, 'element 2')
            ]);
          }`)
      ]);
    });

    it('Uint8Array.from(string) creates from string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = Uint8Array.from("ABC");
            ht_return([
              ht_testResult(arr.length, 3, 'length'),
              ht_testResult(arr[0], 65, 'A'),
              ht_testResult(arr[1], 66, 'B'),
              ht_testResult(arr[2], 67, 'C')
            ]);
          }`)
      ]);
    });

    it('Uint8Array.of(...elements) creates from arguments', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = Uint8Array.of(1, 2, 3, 4, 5);
            ht_return([
              ht_testResult(arr.length, 5, 'length'),
              ht_testResult(arr[0], 1, 'element 0'),
              ht_testResult(arr[4], 5, 'element 4')
            ]);
          }`)
      ]);
    });

    it('Uint8Array.BYTES_PER_ELEMENT is 1', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Uint8Array.BYTES_PER_ELEMENT, 1, 'BYTES_PER_ELEMENT')
            ]);
          }`)
      ]);
    });
  });

  describe('Instance Methods', async () => {
    it('.set(source, offset) copies source array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(10);
            arr.set([1, 2, 3], 2);
            ht_return([
              ht_testResult(arr[0], 0, 'before offset'),
              ht_testResult(arr[1], 0, 'before offset'),
              ht_testResult(arr[2], 1, 'offset position'),
              ht_testResult(arr[3], 2, 'offset + 1'),
              ht_testResult(arr[4], 3, 'offset + 2')
            ]);
          }`)
      ]);
    });

    it('.set(Uint8Array, offset) copies from another Uint8Array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const source = new Uint8Array([10, 20, 30]);
            const target = new Uint8Array(5);
            target.set(source, 1);
            ht_return([
              ht_testResult(target[0], 0, 'before offset'),
              ht_testResult(target[1], 10, 'offset position'),
              ht_testResult(target[2], 20, 'offset + 1'),
              ht_testResult(target[3], 30, 'offset + 2')
            ]);
          }`)
      ]);
    });

    it('.subarray(start, end) returns slice', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4, 5]);
            const subArr = arr.subarray(2, 5);
            ht_return([
              ht_testResult(subArr.length, 3, 'subarray length'),
              ht_testResult(subArr[0], 2, 'first element'),
              ht_testResult(subArr[1], 3, 'second element'),
              ht_testResult(subArr[2], 4, 'third element')
            ]);
          }`)
      ]);
    });

    it('.subarray(start) returns slice to end', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4]);
            const subArr = arr.subarray(2);
            ht_return([
              ht_testResult(subArr.length, 3, 'subarray length'),
              ht_testResult(subArr[0], 2, 'first element'),
              ht_testResult(subArr[2], 4, 'last element')
            ]);
          }`)
      ]);
    });

    it('.slice(start, end) returns copy slice', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4]);
            const sliced = arr.slice(1, 4);
            arr[2] = 99; // Modify original
            ht_return([
              ht_testResult(sliced.length, 3, 'slice length'),
              ht_testResult(sliced[0], 1, 'first element'),
              ht_testResult(sliced[1], 2, 'second element (unchanged)'),
              ht_testResult(sliced[2], 3, 'third element')
            ]);
          }`)
      ]);
    });

    it('.subarray() without arguments returns entire array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4]);
            const subArr = arr.subarray();
            ht_return([
              ht_testResult(subArr.length, 5, 'subarray length'),
              ht_testResult(subArr[0], 0, 'first element'),
              ht_testResult(subArr[4], 4, 'last element')
            ]);
          }`)
      ]);
    });

    it('.slice() without arguments returns entire array copy', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4]);
            const sliced = arr.slice();
            arr[2] = 99; // Modify original
            ht_return([
              ht_testResult(sliced.length, 5, 'slice length'),
              ht_testResult(sliced[0], 0, 'first element'),
              ht_testResult(sliced[2], 2, 'third element (unchanged)'),
              ht_testResult(sliced[4], 4, 'last element')
            ]);
          }`)
      ]);
    });

    it('.fill(value) fills entire array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(5);
            arr.fill(42);
            ht_return([
              ht_testResult(arr[0], 42, 'element 0'),
              ht_testResult(arr[1], 42, 'element 1'),
              ht_testResult(arr[4], 42, 'element 4')
            ]);
          }`)
      ]);
    });

    it('.fill(value, start, end) fills range', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([0, 1, 2, 3, 4]);
            arr.fill(99, 1, 4);
            ht_return([
              ht_testResult(arr[0], 0, 'before start'),
              ht_testResult(arr[1], 99, 'start position'),
              ht_testResult(arr[2], 99, 'middle'),
              ht_testResult(arr[3], 99, 'end - 1'),
              ht_testResult(arr[4], 4, 'after end')
            ]);
          }`)
      ]);
    });
  });

  describe('Property Access', async () => {
    it('.length property access works', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(10);
            ht_return([
              ht_testResult(arr.length, 10, 'length property')
            ]);
          }`)
      ]);
    });

    it('indexing get works', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array([10, 20, 30]);
            ht_return([
              ht_testResult(arr[0], 10, 'index 0'),
              ht_testResult(arr[1], 20, 'index 1'),
              ht_testResult(arr[2], 30, 'index 2')
            ]);
          }`)
      ]);
    });

    it('indexing set works', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(5);
            arr[0] = 100;
            arr[2] = 200;
            arr[4] = 255;
            ht_return([
              ht_testResult(arr[0], 100, 'set index 0'),
              ht_testResult(arr[1], 0, 'unset index'),
              ht_testResult(arr[2], 200, 'set index 2'),
              ht_testResult(arr[4], 255, 'set index 4')
            ]);
          }`)
      ]);
    });
  });

  describe('roByteArray Interop', async () => {
    it('can cast Uint8Array to roByteArray', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([1, 2, 3]);
            const ba = u8 as any as roByteArray;
            ht_return([
              ht_testResult(type(ba), "roByteArray", "type check"),
              ht_testResult(ba.Count(), 3, "count"),
              ht_testResult(ba[0], 1, "element access")
            ]);
          }`)
      ]);
    });

    it('can call roByteArray methods directly on Uint8Array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([1, 2, 3]);
            // hs:disable-next-line HS-1163
            const count = (u8 as any).Count();
            // hs:disable-next-line HS-1163
            const first = (u8 as any)[0];
            ht_return([
              ht_testResult(count, 3, "Count() method"),
              ht_testResult(first, 1, "index access")
            ]);
          }`)
      ]);
    });

    it('can use Uint8Array with WriteFile API', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
            const ba = u8 as any as roByteArray;
            const tempPath = "tmp:/test_uint8array_write.brs";

            const writeSuccess = ba.WriteFile(tempPath);
            const readBa = CreateObject("roByteArray");
            const readSuccess = readBa.ReadFile(tempPath);

            ht_return([
              ht_testResult(writeSuccess, true, "write success"),
              ht_testResult(readSuccess, true, "read success"),
              ht_testResult(readBa.Count(), 5, "read length"),
              ht_testResult(readBa[0], 72, "read byte 0"),
              ht_testResult(readBa[4], 111, "read byte 4")
            ]);
          }`)
      ]);
    });

    it('can use Uint8Array with ReadFile API', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const writeBa = CreateObject("roByteArray");
            writeBa.Push(10);
            writeBa.Push(20);
            writeBa.Push(30);
            const tempPath = "tmp:/test_uint8array_read.brs";
            const writeSuccess = writeBa.WriteFile(tempPath);
            const u8 = new Uint8Array(0) as any as roByteArray;
            const readSuccess = u8.ReadFile(tempPath);

            ht_return([
              ht_testResult(writeSuccess, true, "write success"),
              ht_testResult(readSuccess, true, "read success"),
              ht_testResult(u8.Count(), 3, "read length"),
              ht_testResult(u8[0], 10, "read byte 0"),
              ht_testResult(u8[1], 20, "read byte 1"),
              ht_testResult(u8[2], 30, "read byte 2")
            ]);
          }`)
      ]);
    });

    it('can use roByteArray.Slice() method (native method)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([0, 1, 2, 3, 4, 5]);
            const sliced = u8.slice(2, 5);
            ht_return([
              ht_testResult(type(sliced), "roByteArray", "slice type"),
              ht_testResult(sliced.length, 3, "slice length"),
              ht_testResult(sliced[0], 2, "slice element 0"),
              ht_testResult(sliced[2], 4, "slice element 2")
            ]);
          }`)
      ]);
    });

    it('can use roByteArray.Push() method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([1, 2, 3]) as any as roByteArray;
            u8.Push(4);
            u8.Push(5);
            ht_return([
              ht_testResult(u8.Count(), 5, "count after push"),
              ht_testResult(u8[3], 4, "pushed element 0"),
              ht_testResult(u8[4], 5, "pushed element 1")
            ]);
          }`)
      ]);
    });

    //This is not supported in brs-engine
    it.skip('can use roByteArray.SetResize() method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const u8 = new Uint8Array([1, 2, 3]) as any as roByteArray;
            u8.SetResize(5, false);
            ht_return([
              ht_testResult(u8.Count(), 5, "resized count"),
              ht_testResult(u8[0], 1, "preserved element 0"),
              ht_testResult(u8[2], 3, "preserved element 2"),
              ht_testResult(u8[4], 0, "new element")
            ]);
          }`)
      ]);
    });
  });
});

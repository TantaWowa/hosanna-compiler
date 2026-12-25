const wordsPerSpan = 4;
const maxBytesPerSpan = 1 + wordsPerSpan * 5;

export function encodeSpans(spans: Int32Array): Buffer {
  const data = Buffer.allocUnsafe(4 + (spans.length / wordsPerSpan) * maxBytesPerSpan);
  let offset = data.writeUInt32LE(spans.length);
  let source = 0;
  let line = 0;

  function write(value: number) {
    while (value >= 128) {
      data[offset++] = (value & 127) | 128;
      value >>>= 7;
    }
    data[offset++] = value;
  }

  for (let i = 0; i < spans.length; i += wordsPerSpan) {
    if (source !== spans[i]) {
      data[offset++] = 0;
      source = spans[i];
      write(source);
    }
    const delta = spans[i + 1] - line;
    line = spans[i + 1];
    write(delta < 0 ? -2 * delta : 2 * delta + 1);
    write(spans[i + 2] + 1);
    write(spans[i + 3]);
  }
  return data.subarray(0, offset);
}

export function decodeSpans(data: Buffer): Int32Array {
  const count = data.readUInt32LE(0);
  let offset = 4;
  if (count % wordsPerSpan || (count / wordsPerSpan) * 3 > data.length - offset) {
    throw new Error('Invalid cached source map span count');
  }
  const spans = new Int32Array(count);
  let source = 0;
  let line = 0;

  function read(): number {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = data.readUInt8(offset++);
      if (shift === 28 && byte > 15) break;
      value |= (byte & 127) << shift;
      if (byte < 128) return value >>> 0;
    }
    throw new Error('Invalid cached source map span');
  }

  for (let i = 0; i < count; i += wordsPerSpan) {
    if (data[offset] === 0) {
      offset++;
      source = read();
    }
    const delta = read();
    line += delta & 1 ? delta >>> 1 : -(delta >>> 1);
    spans[i] = source;
    spans[i + 1] = line;
    spans[i + 2] = read() - 1;
    spans[i + 3] = read();
  }
  if (offset !== data.length) throw new Error('Unexpected trailing source map span data');
  return spans;
}

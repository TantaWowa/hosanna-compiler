import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

type PrimitiveUnion = string | number | boolean | undefined;

describe('strict equality across union and incompatible primitive types', () => {
  it('matches TypeScript for union-vs-string strict inequality, strict equality, and reversed operands', async () => {
    const tsHandled = (result: PrimitiveUnion) => result !== 'hs:decline';
    const tsHandledReversed = (result: PrimitiveUnion) => 'hs:decline' !== result;
    const tsDeclined = (result: PrimitiveUnion) => result === 'hs:decline';
    const tsDeclinedReversed = (result: PrimitiveUnion) => 'hs:decline' === result;

    const samples: PrimitiveUnion[] = [
      'hs:decline',
      0,
      1,
      false,
      true,
      undefined,
      'other',
      '',
      '0',
      'false',
      'undefined',
    ];

    const expectedHandled = samples.map(tsHandled);
    const expectedHandledReversed = samples.map(tsHandledReversed);
    const expectedDeclined = samples.map(tsDeclined);
    const expectedDeclinedReversed = samples.map(tsDeclinedReversed);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/handled.ts',
        `export function handled(result: string | number | boolean | undefined) {
  return result !== 'hs:decline';
}

export function handledReversed(result: string | number | boolean | undefined) {
  return 'hs:decline' !== result;
}

export function declined(result: string | number | boolean | undefined) {
  return result === 'hs:decline';
}

export function declinedReversed(result: string | number | boolean | undefined) {
  return 'hs:decline' === result;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { handled, handledReversed, declined, declinedReversed } from './handled';

function _main() {
  const samples: (string | number | boolean | undefined)[] = [
    'hs:decline',
    0,
    1,
    false,
    true,
    undefined,
    'other',
    '',
    '0',
    'false',
    'undefined',
  ];

  const gotHandled: boolean[] = [];
  const gotHandledReversed: boolean[] = [];
  const gotDeclined: boolean[] = [];
  const gotDeclinedReversed: boolean[] = [];

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    gotHandled.push(handled(sample));
    gotHandledReversed.push(handledReversed(sample));
    gotDeclined.push(declined(sample));
    gotDeclinedReversed.push(declinedReversed(sample));
  }

  ht_return([
    ht_testResult(gotHandled, ${JSON.stringify(expectedHandled)}, 'result !== hs:decline'),
    ht_testResult(gotHandledReversed, ${JSON.stringify(expectedHandledReversed)}, 'hs:decline !== result'),
    ht_testResult(gotDeclined, ${JSON.stringify(expectedDeclined)}, 'result === hs:decline'),
    ht_testResult(gotDeclinedReversed, ${JSON.stringify(expectedDeclinedReversed)}, 'hs:decline === result'),
  ]);
}
`
      ),
    ]);

    const handledBrs = getBrsFile(suite.files, 'source/handled.brs');
    expect(handledBrs).toContain('not hs_equal(');
    expect(handledBrs).toContain('hs_equal(');
    expect(handledBrs).not.toContain('hs_toString(');
    expect(handledBrs).not.toMatch(/result\s*(?:<>|=)\s*"hs:decline"/);
    expect(handledBrs).not.toMatch(/"hs:decline"\s*(?:<>|=)\s*result/);
  });

  it('matches TypeScript across mixed primitive unions, unknown values, and non-string literals without coercion', async () => {
    const check = (value: PrimitiveUnion, unknownValue: unknown) => [
      value === '0',
      '0' === value,
      value !== '0',
      '0' !== value,
      value === 0,
      0 === value,
      value !== 0,
      0 !== value,
      value === false,
      false === value,
      value !== false,
      false !== value,
      value === 'false',
      'false' === value,
      value === 'undefined',
      'undefined' === value,
      unknownValue === 'hs:decline',
      'hs:decline' === unknownValue,
      unknownValue !== 'hs:decline',
      'hs:decline' !== unknownValue,
      unknownValue === '0',
      '0' === unknownValue,
      unknownValue === 0,
      0 === unknownValue,
      unknownValue === false,
      false === unknownValue,
    ];

    const inputs: PrimitiveUnion[] = ['hs:decline', 0, 1, false, true, undefined, '0', 'false', 'undefined', 'other'];
    const tsExpected = inputs.map((v) => check(v, v));

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/compare.ts',
        `export function compareValue(value: string | number | boolean | undefined, unknownValue: unknown): boolean[] {
  return [
    value === '0',
    '0' === value,
    value !== '0',
    '0' !== value,
    value === 0,
    0 === value,
    value !== 0,
    0 !== value,
    value === false,
    false === value,
    value !== false,
    false !== value,
    value === 'false',
    'false' === value,
    value === 'undefined',
    'undefined' === value,
    unknownValue === 'hs:decline',
    'hs:decline' === unknownValue,
    unknownValue !== 'hs:decline',
    'hs:decline' !== unknownValue,
    unknownValue === '0',
    '0' === unknownValue,
    unknownValue === 0,
    0 === unknownValue,
    unknownValue === false,
    false === unknownValue,
  ];
}

export function compareStringOrNumber(value: string | number): boolean[] {
  return [
    value === '0',
    '0' === value,
    value !== '0',
    '0' !== value,
    value === 0,
    0 === value,
    value !== 0,
    0 !== value,
  ];
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { compareValue, compareStringOrNumber } from './compare';

function _main() {
  const inputs: (string | number | boolean | undefined)[] = [
    'hs:decline',
    0,
    1,
    false,
    true,
    undefined,
    '0',
    'false',
    'undefined',
    'other',
  ];

  const results: boolean[][] = [];
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    results.push(compareValue(item, item));
  }

  ht_return([
    ht_testResult(results, ${JSON.stringify(tsExpected)}, 'mixed union and unknown strict comparisons'),
    ht_testResult(compareStringOrNumber(0), [false, false, true, true, true, true, false, false], 'string | number with 0'),
    ht_testResult(compareStringOrNumber('0'), [true, true, false, false, false, false, true, true], 'string | number with "0"'),
  ]);
}
`
      ),
    ]);

    const compareBrs = getBrsFile(suite.files, 'source/compare.brs');
    expect(compareBrs).not.toContain('hs_toString(');
    expect(compareBrs).not.toContain('hs_Number(');
    expect(compareBrs).not.toContain('hs_truthy(');
  });

  it('exercises pooled and virtual slideshow key handlers returning signal setter numbers', async () => {
    const bubble = 'hs:decline';
    const tsRunSlideshows = () => {
      const createSignal = (initial: number): [() => number, (nextValue: number) => number] => {
        let value = initial;
        return [
          () => value,
          (nextValue: number) => {
            value = nextValue;
            return value;
          },
        ];
      };

      const onPress = (action: () => number | boolean | undefined) => {
        return (pressed: boolean): string | number | boolean | undefined => {
          if (!pressed) return bubble;
          return action();
        };
      };

      const handleKey = (
        handlers: Record<string, (pressed: boolean) => string | number | boolean | undefined>,
        key: string,
        pressed: boolean
      ): boolean => {
        const handler = handlers[key];
        if (!handler) return false;
        const verdict = handler(pressed);
        return verdict !== bubble && bubble !== verdict && !(verdict === bubble) && !(bubble === verdict);
      };

      const createSlideshow = (mode: 'pooled' | 'virtual', slideCount: number, poolSize: number, windowSize: number) => {
        const [get, write] = createSignal(0);
        const go = (index: number) => write(Math.max(0, Math.min(slideCount - 1, index)));
        const handlers: Record<string, (pressed: boolean) => string | number | boolean | undefined> = {
          left: onPress(() => go(get() - 1)),
          right: onPress(() => go(get() + 1)),
        };

        const activeSlots = () => {
          const current = get();
          if (mode === 'pooled') {
            const first = Math.max(0, Math.min(slideCount - poolSize, current - 1));
            const positions: number[] = [];
            for (let slot = 0; slot < poolSize; slot++) {
              positions.push(first + ((slot - (first % poolSize) + poolSize) % poolSize));
            }
            return positions;
          }
          const visible: number[] = [];
          for (let i = 0; i < slideCount; i++) {
            if (Math.abs(current - i) <= windowSize) visible.push(i);
          }
          return visible;
        };

        return {
          press: (key: string, pressed: boolean) => handleKey(handlers, key, pressed),
          index: get,
          slots: activeSlots,
        };
      };

      const pooled = createSlideshow('pooled', 5, 3, 1);
      const virtual = createSlideshow('virtual', 5, 3, 1);

      const pooledEvents = [
        pooled.press('right', true),
        pooled.index(),
        pooled.press('right', false),
        pooled.press('right', true),
        pooled.index(),
        pooled.press('left', true),
        pooled.index(),
        pooled.press('left', true),
        pooled.index(),
        pooled.press('up', true),
      ];

      const virtualEvents = [
        virtual.press('right', true),
        virtual.index(),
        virtual.press('right', false),
        virtual.press('right', true),
        virtual.index(),
        virtual.press('left', true),
        virtual.index(),
        virtual.press('left', true),
        virtual.index(),
        virtual.press('down', true),
      ];

      return {
        pooledEvents,
        pooledSlots: pooled.slots(),
        virtualEvents,
        virtualSlots: virtual.slots(),
      };
    };

    const tsExpected = tsRunSlideshows();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/slideshow.ts',
        `const bubble = 'hs:decline';

function createSignal(initial: number): [() => number, (nextValue: number) => number] {
  let value = initial;
  return [
    () => value,
    (nextValue: number) => {
      value = nextValue;
      return value;
    },
  ];
}

function onPress(action: () => number | boolean | undefined) {
  return (pressed: boolean): string | number | boolean | undefined => {
    if (!pressed) return bubble;
    return action();
  };
}

function handleKey(
  handlers: Record<string, (pressed: boolean) => string | number | boolean | undefined>,
  key: string,
  pressed: boolean
): boolean {
  const handler = handlers[key];
  if (!handler) return false;
  const verdict = handler(pressed);
  return verdict !== bubble && bubble !== verdict && !(verdict === bubble) && !(bubble === verdict);
}

function createSlideshow(mode: 'pooled' | 'virtual', slideCount: number, poolSize: number, windowSize: number) {
  const [get, write] = createSignal(0);
  const go = (index: number) => write(Math.max(0, Math.min(slideCount - 1, index)));
  const handlers: Record<string, (pressed: boolean) => string | number | boolean | undefined> = {
    left: onPress(() => go(get() - 1)),
    right: onPress(() => go(get() + 1)),
  };

  const activeSlots = () => {
    const current = get();
    if (mode === 'pooled') {
      const first = Math.max(0, Math.min(slideCount - poolSize, current - 1));
      const positions: number[] = [];
      for (let slot = 0; slot < poolSize; slot++) {
        positions.push(first + ((slot - (first % poolSize) + poolSize) % poolSize));
      }
      return positions;
    }
    const visible: number[] = [];
    for (let i = 0; i < slideCount; i++) {
      if (Math.abs(current - i) <= windowSize) visible.push(i);
    }
    return visible;
  };

  return {
    press: (key: string, pressed: boolean) => handleKey(handlers, key, pressed),
    index: get,
    slots: activeSlots,
  };
}

export function runSlideshows() {
  const pooled = createSlideshow('pooled', 5, 3, 1);
  const virtual = createSlideshow('virtual', 5, 3, 1);

  const pooledEvents = [
    pooled.press('right', true),
    pooled.index(),
    pooled.press('right', false),
    pooled.press('right', true),
    pooled.index(),
    pooled.press('left', true),
    pooled.index(),
    pooled.press('left', true),
    pooled.index(),
    pooled.press('up', true),
  ];

  const virtualEvents = [
    virtual.press('right', true),
    virtual.index(),
    virtual.press('right', false),
    virtual.press('right', true),
    virtual.index(),
    virtual.press('left', true),
    virtual.index(),
    virtual.press('left', true),
    virtual.index(),
    virtual.press('down', true),
  ];

  return {
    pooledEvents,
    pooledSlots: pooled.slots(),
    virtualEvents,
    virtualSlots: virtual.slots(),
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runSlideshows } from './slideshow';

function _main() {
  const result = runSlideshows();
  ht_return([
    ht_testResult(result.pooledEvents, ${JSON.stringify(tsExpected.pooledEvents)}, 'pooled slideshow key events'),
    ht_testResult(result.pooledSlots, ${JSON.stringify(tsExpected.pooledSlots)}, 'pooled slideshow slots'),
    ht_testResult(result.virtualEvents, ${JSON.stringify(tsExpected.virtualEvents)}, 'virtual slideshow key events'),
    ht_testResult(result.virtualSlots, ${JSON.stringify(tsExpected.virtualSlots)}, 'virtual slideshow slots'),
  ]);
}
`
      ),
    ]);

    const slideshowBrs = getBrsFile(suite.files, 'source/slideshow.brs');
    expect(slideshowBrs).toContain('hs_equal(');
    expect(slideshowBrs).not.toMatch(/verdict\s*(?:<>|=)\s*m\.bubble/);
  });
});

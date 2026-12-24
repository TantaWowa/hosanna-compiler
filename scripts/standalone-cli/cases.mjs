const namedExport = 'Default exports of classes and functions require a name.';

export const rejected = [
  {
    name: '1-syntax',
    text: 'export function test(value:number) { const x = ; return value; }',
    code: 'TS1109',
    message: 'Expression expected.',
    start: 48, end: 49,
  },
  {
    name: '2-bomDiag',
    text: '\uFEFFexport function f(n:Date){ return n; }',
    code: 'HS-1083',
    message: "DateTypeNotSupported: Type 'Date' is not supported in BrightScript. Please use 'HsDate' instead.",
    start: 21, end: 25,
  },
  {
    name: '2-anonymousClass',
    text: 'export default class { method(){return 4;} }',
    code: 'HS-1000',
    message: namedExport,
    start: 0, end: 44,
  },
  {
    name: '2-anonymousFunction',
    text: 'export default function(v:number){return v+1;}',
    code: 'HS-1000',
    message: namedExport,
    start: 0, end: 46,
  },
  {
    name: '3-autoAccessor',
    options: { includeComments: true, enableAsyncAwait: true },
    text: 'export class A { accessor x=123; f(){return this.x;} }',
    code: 'HS-1000',
    message: 'Auto-accessor properties are not supported.',
    start: 17, end: 32,
  },
];

const runtime = {
  'components/hs_bridge_core.brs': 'c1d6b159de3bb16a9ea674cbd515dae5eef9ad395bcabe9a3b3a2e4611cacadb',
  'components/hs_bridge_data.brs': 'dda54a4c59bb7016a08a019982cb3f4fe626a524c10b476de494080ad95e33f2',
  'components/hs_bridge_reflection.brs': '622776f718c957a1f028ace5dd28c7015255d0569673a560d76dda72a688f36c',
};

export const accepted = [
  {
    name: '1-comments',
    text: [
      '// header',
      'export function text(n:number) {',
      '  // keep next',
      '  const url = "https://demo.test/a//b"; // after',
      '  /* new line */',
      '  const output = {',
      '    first: n, // first',
      '    second: url, /* second */',
      '  };',
      '  const list = [',
      '    n, // array',
      '    3, // last',
      '  ];',
      '  return output.second + list[0]; // final',
      '}',
      '// footer',
    ].join('\r\n'),
    options: { includeComments: true },
    hashes: {
      ...runtime,
      'source/source-0.brs': '50a6a487fe5422d020e25ba8a5c8ea50acf6cad169afd6a616df042107b89bf4',
      'source/source-0.brs.map': '4d53bdc6849ff90e9832123b0b99f7fdba21d9d042092c0cb2ee2c9193c981f1',
    },
    mapping: { statement: 'return output.second', token: 'second', line: 14, column: 16 },
    call: '__hs_m_main_1().text(7)',
    result: 'https://demo.test/a//b7',
  },
  {
    name: '1-dateComment',
    text: '// hs:no-module\nfunction text(n:number){ /* start */ return n+2; }',
    options: { includeComments: true },
    hashes: {
      ...runtime,
      'components/hs_bridge_reflection.brs': '2c62bdf9336131bff42a84f0e955f9670f4660090568e392ca1cc3a4c3762985',
      'source/source-0.brs': '4f2183a23ca888124eea56dfdcc23e575b3fb9e170e537dc950f98bb6621d303',
      'source/source-0.brs.map': '8d30b54a0fa2305e73059596dc364dd8574227c970518931a20e474ed73aae2f',
    },
    mapping: { statement: 'return n + 2', token: '2', line: 2, column: 46 },
    call: 'text(7)',
    result: 9,
  },
  {
    name: '2-bom',
    text: '\uFEFFexport function f(n:number){ return n + 1; }',
    hashes: {
      ...runtime,
      'source/source-0.brs': '6555f173e2ed4b8fba5218c151e6adace9091fd7c957509d9960f3769d952485',
      'source/source-0.brs.map': '6c630e1234edab16b2dd183ae6b4e174342e394c46e10aa30fff433aa57fb1f1',
    },
    mapping: { statement: 'return n + 1', token: '1', line: 1, column: 41 },
    call: '__hs_m_main_1().f(7)',
    result: 8,
  },
];

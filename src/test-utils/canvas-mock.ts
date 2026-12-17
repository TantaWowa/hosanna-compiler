/**
 * Lightweight canvas stub so that the `brs-engine` Node bundle can be loaded even when the
 * native `canvas` npm package fails to compile (missing system libs, broken
 * prebuild, pnpm phantom-dependency issues, etc.).
 *
 * The transpiler test-runner never exercises Roku 2D drawing APIs, so
 * every method here is a harmless no-op that satisfies the canvas API
 * surface that bundle touches at require-time and during BrightScript execution.
 */

class StubContext2d {
  canvas: any;
  fillStyle = '#000';
  strokeStyle = '#000';
  lineWidth = 1;
  font = '10px sans-serif';
  textAlign = 'start';
  textBaseline = 'alphabetic';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  imageSmoothingEnabled = true;
  shadowBlur = 0;
  shadowColor = 'rgba(0,0,0,0)';
  shadowOffsetX = 0;
  shadowOffsetY = 0;
  lineCap = 'butt' as const;
  lineJoin = 'miter' as const;
  miterLimit = 10;
  lineDashOffset = 0;

  // Drawing
  clearRect(..._: any[]) { }
  fillRect(..._: any[]) { }
  strokeRect(..._: any[]) { }
  fillText(..._: any[]) { }
  strokeText(..._: any[]) { }
  measureText(_text: string) { return { width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 }; }

  // Paths
  beginPath() { }
  closePath() { }
  moveTo(..._: any[]) { }
  lineTo(..._: any[]) { }
  bezierCurveTo(..._: any[]) { }
  quadraticCurveTo(..._: any[]) { }
  arc(..._: any[]) { }
  arcTo(..._: any[]) { }
  ellipse(..._: any[]) { }
  rect(..._: any[]) { }
  fill(..._: any[]) { }
  stroke(..._: any[]) { }
  clip(..._: any[]) { }
  isPointInPath(..._: any[]) { return false; }
  isPointInStroke(..._: any[]) { return false; }

  // Transforms
  scale(..._: any[]) { }
  rotate(..._: any[]) { }
  translate(..._: any[]) { }
  transform(..._: any[]) { }
  setTransform(..._: any[]) { }
  resetTransform() { }
  getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }

  // Image drawing
  drawImage(..._: any[]) { }

  // Pixel manipulation
  createImageData(w: number, h: number) { return new StubImageData(w, h); }
  getImageData(sx: number, sy: number, sw: number, sh: number) { return new StubImageData(sw, sh); }
  putImageData(..._: any[]) { }

  // State
  save() { }
  restore() { }

  // Line dashes
  getLineDash() { return []; }
  setLineDash(_: number[]) { }

  // Gradients/Patterns
  createLinearGradient(..._: any[]) { return new StubCanvasGradient(); }
  createRadialGradient(..._: any[]) { return new StubCanvasGradient(); }
  createConicGradient(..._: any[]) { return new StubCanvasGradient(); }
  createPattern(..._: any[]) { return new StubCanvasPattern(); }
}

class StubCanvas {
  width: number;
  height: number;
  private _ctx: StubContext2d;

  constructor(width = 300, height = 150) {
    this.width = width;
    this.height = height;
    this._ctx = new StubContext2d();
    this._ctx.canvas = this;
  }

  getContext(_type: string) { return this._ctx; }
  toBuffer(..._: any[]) { return Buffer.alloc(0); }
  toDataURL(..._: any[]) { return 'data:image/png;base64,'; }
  createPNGStream(..._: any[]) { return { on: () => { }, pipe: () => { } }; }
  createJPEGStream(..._: any[]) { return { on: () => { }, pipe: () => { } }; }
  createPDFStream(..._: any[]) { return { on: () => { }, pipe: () => { } }; }
}

class StubImage {
  src = '';
  width = 0;
  height = 0;
  naturalWidth = 0;
  naturalHeight = 0;
  complete = false;
  onload: (() => void) | null = null;
  onerror: ((e: any) => void) | null = null;
}

class StubImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
  toString() { return '[object ImageData]'; }
}

class StubCanvasGradient {
  addColorStop(..._: any[]) { }
}

class StubCanvasPattern {
  setTransform(..._: any[]) { }
}

class StubDOMMatrix {
  a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
  m11 = 1; m12 = 0; m13 = 0; m14 = 0;
  m21 = 0; m22 = 1; m23 = 0; m24 = 0;
  m31 = 0; m32 = 0; m33 = 1; m34 = 0;
  m41 = 0; m42 = 0; m43 = 0; m44 = 1;
  is2D = true;
  isIdentity = true;
}

class StubDOMPoint {
  x = 0; y = 0; z = 0; w = 1;
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
}

function createCanvas(width?: number, height?: number) { return new StubCanvas(width, height); }
function createImageData(w: number, h: number) { return new StubImageData(w, h); }
function loadImage(_src: string): Promise<StubImage> {
  const img = new StubImage();
  img.complete = true;
  return Promise.resolve(img);
}
function registerFont(..._: any[]) { }
function deregisterAllFonts() { }

export const canvasMock = {
  Canvas: StubCanvas,
  Context2d: StubContext2d,
  CanvasRenderingContext2D: StubContext2d,
  CanvasGradient: StubCanvasGradient,
  CanvasPattern: StubCanvasPattern,
  Image: StubImage,
  ImageData: StubImageData,
  PNGStream: class { },
  PDFStream: class { },
  JPEGStream: class { },
  DOMMatrix: StubDOMMatrix,
  DOMPoint: StubDOMPoint,
  registerFont,
  deregisterAllFonts,
  createCanvas,
  createImageData,
  loadImage,
  backends: {},
  version: '0.0.0-mock',
};

import { deflateSync, inflateSync } from 'zlib';

export const WIDTH = 384;
const STRIDE = WIDTH / 8;
export const MAX_ROWS = 1600;
export type Raster = { pixels: Uint8Array; rows: number };
export type Tone = 'dither' | 'mono';
const screen = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function join(parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}

function paeth(left: number, above: number, diagonal: number) {
  const pred = left + above - diagonal;
  const dl = Math.abs(pred - left), da = Math.abs(pred - above), dd = Math.abs(pred - diagonal);
  return dl <= da && dl <= dd ? left : da <= dd ? above : diagonal;
}

export function canvasGray(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const rows = view.getUint32(20);
  const channels = png[25] === 6 ? 4 : png[25] === 2 ? 3 : 0;
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(16) !== WIDTH || !rows || rows > MAX_ROWS ||
      png[24] !== 8 || !channels || png[28]) throw new Error('系统画布格式不支持');
  const data = [];
  for (let pos = 8; pos + 12 <= png.length;) {
    const size = view.getUint32(pos);
    if (view.getUint32(pos + 4) === 0x49444154) data.push(png.subarray(pos + 8, pos + 8 + size));
    pos += size + 12;
  }
  const bytes = inflateSync(join(data));
  const pitch = WIDTH * channels + 1;
  if (bytes.length !== rows * pitch) throw new Error('画布数据不完整');
  const gray = new Uint8Array(WIDTH * rows);
  for (let row = 0; row < rows; row++) {
    const start = row * pitch + 1, filter = bytes[start - 1];
    if (filter > 4) throw new Error('未知的图像滤镜');
    for (let pos = start; pos < start + pitch - 1; pos++) {
      const left = pos >= start + channels ? bytes[pos - channels] : 0;
      const above = row ? bytes[pos - pitch] : 0;
      const diag = row && pos >= start + channels ? bytes[pos - pitch - channels] : 0;
      bytes[pos] += filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? above :
        filter === 3 ? (left + above) >> 1 : paeth(left, above, diag);
    }
    for (let col = 0; col < WIDTH; col++) {
      const pos = start + col * channels;
      gray[row * WIDTH + col] = (77 * bytes[pos] + 150 * bytes[pos + 1] + 29 * bytes[pos + 2]) >> 8;
    }
  }
  return gray;
}

export function rasterize(gray: Uint8Array, tone: Tone): Raster {
  const rows = gray.length / WIDTH;
  if (!Number.isInteger(rows) || !rows || rows > MAX_ROWS) throw new Error('请缩短文字或裁剪照片');
  const pixels = new Uint8Array(rows * STRIDE);
  for (let index = 0; index < gray.length; index++) {
    const limit = tone === 'mono' ? 145 : screen[index % 4 + 4 * (Math.floor(index / WIDTH) % 4)] * 16 + 8;
    if (gray[index] < limit) pixels[index >> 3] |= 128 >> (index % 8);
  }
  if (!pixels.some(value => value !== 0)) throw new Error('没有可打印的黑色像素，请调整内容');
  return { pixels, rows };
}

export function job(raster: Raster, marginRows = 80) {
  if (!Number.isInteger(marginRows) || marginRows < 0 || marginRows > 160) throw new Error('底部留白超出范围');
  const height = raster.rows + marginRows;
  if (!Number.isInteger(raster.rows) || raster.rows < 1 || raster.rows > MAX_ROWS ||
      raster.pixels.length !== raster.rows * STRIDE) throw new Error('点阵尺寸错误');
  return join([new Uint8Array([27,64,31,17,2,3,31,17,11,29,118,48,0,48,0,height & 255,height >> 8]),
    raster.pixels, new Uint8Array(marginRows * STRIDE)]);
}

function chunk(name: string, content: Uint8Array) {
  const block = new Uint8Array(content.length + 12);
  const view = new DataView(block.buffer);
  view.setUint32(0, content.length);
  for (let index = 0; index < 4; index++) block[index + 4] = name.charCodeAt(index);
  block.set(content, 8);
  let check = -1;
  for (let index = 4; index < block.length - 4; index++) {
    check ^= block[index];
    for (let bit = 0; bit < 8; bit++) check = (check >>> 1) ^ (check & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(block.length - 4, ~check);
  return block;
}

export function preview(raster: Raster) {
  const header = new Uint8Array([0,0,1,128,0,0,0,0,1,0,0,0,0]);
  new DataView(header.buffer).setUint32(4, raster.rows);
  const lines = new Uint8Array((STRIDE + 1) * raster.rows);
  for (let index = 0; index < raster.pixels.length; index++) {
    lines[index + 1 + Math.floor(index / STRIDE)] = ~raster.pixels[index];
  }
  return join([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(lines)),chunk('IEND',new Uint8Array(0))]);
}

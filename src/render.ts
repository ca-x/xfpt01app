import { Image, OffscreenCanvas, token, type PickedImage } from 'nsh';
import { canvasGray, MAX_ROWS, WIDTH } from './raster';

function canvas(height: number) {
  if (height > MAX_ROWS) throw new Error('内容过长，请分段打印');
  const surface = new OffscreenCanvas(WIDTH, height);
  const context = surface.getContext('2d');
  context.fillStyle = token('paper');
  context.fillRect(0, 0, WIDTH, height);
  context.fillStyle = token('ink');
  return { surface, context };
}

async function decode(surface: OffscreenCanvas) {
  const image = await surface.convertToBlob({ scale: 1 });
  return canvasGray(new Uint8Array(await image.arrayBuffer()));
}

export async function renderPhoto(photo: PickedImage) {
  const height = Math.max(1, Math.round(WIDTH * photo.size.height / photo.size.width));
  const { surface, context } = canvas(height);
  const url = URL.createObjectURL(photo.file);
  try {
    await Image.prefetch(url);
    context.drawImage(url, 0, 0, WIDTH, height);
    return await decode(surface);
  } finally { URL.revokeObjectURL(url); }
}

export async function renderText(value: string, size: number) {
  const font = `${size}px sans-serif`;
  const metrics = canvas(1).context;
  metrics.font = font;
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r\n?/g, '\n').split('\n')) {
    let line = '';
    for (const char of paragraph) {
      if (line && metrics.measureText(line + char).width > WIDTH - 24) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
    lines.push(line);
  }
  const pitch = Math.ceil(size * 1.35);
  const { surface, context } = canvas(lines.length * pitch + 24);
  context.font = font;
  context.textBaseline = 'middle';
  lines.forEach((line, index) => context.fillText(line, 12, 12 + (index + 0.5) * pitch));
  return decode(surface);
}

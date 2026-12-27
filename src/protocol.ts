import { job, type Raster } from './raster';

export type Status = { paper?: boolean; open?: boolean; firmware?: string; battery?: number };
export type Port = { write(data: Uint8Array): Promise<void> };
export const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function report(data: Uint8Array): Status | undefined {
  if (data[0] !== 26) return;
  const code = data[2];
  if (data[1] === 7 && data.length === 5) return { firmware: `${code}.${data[3]}.${data[4]}` };
  if (data.length !== 3) return;
  if (data[1] === 4) return { battery: code };
  if (data[1] === 6 && (code === 136 || code === 137)) return { paper: code === 137 };
  if (data[1] === 5 && (code === 152 || code === 153)) return { open: code === 153 };
}

export async function deadline<Result>(work: Promise<Result>, ms: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failure = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try { return await Promise.race([work, failure]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

export class Session {
  private pending?: { code: number; resolve: () => void; reject: (reason: Error) => void };
  private closed = false;
  private state: Status = {};
  constructor(private port: Port, private update: (state: Status) => void) {}

  receive(bytes: Uint8Array) {
    if (this.closed) return;
    const change = report(bytes);
    if (change) {
      this.state = { ...this.state, ...change };
      this.update(this.state);
    }
    const complete = bytes.length === 3 && bytes[0] === 26 && bytes[1] === 15 && bytes[2] === 12;
    if ((complete || change) && this.pending?.code === bytes[1]) this.pending.resolve();
  }

  close() {
    this.closed = true;
    this.pending?.reject(new Error('蓝牙连接已断开'));
  }

  private async exchange(code: number, send: () => Promise<void>) {
    if (this.closed) throw new Error('请重新连接打印机');
    if (this.pending) throw new Error('打印机正忙');
    const reply = new Promise<void>((resolve, reject) => { this.pending = { code, resolve, reject }; });
    void reply.catch(() => {});
    try {
      await send();
      await deadline(reply, code === 15 ? 15000 : 3500, code === 15 ? '未收到完成通知，请先检查纸张再重试' : '状态查询超时，请重新连接');
    } finally { this.pending = undefined; }
  }

  private async write(bytes: Uint8Array) {
    if (this.closed) throw new Error('蓝牙连接已断开');
    await deadline(this.port.write(bytes), 5000, '发送超时，请检查打印机');
    await sleep(15);
  }

  async refresh(full = false) {
    for (const [command, code] of (full ? [[7,7],[8,4],[17,6],[18,5]] : [[17,6],[18,5]])) {
      await this.exchange(code, () => this.write(new Uint8Array([31,17,command])));
    }
    return this.state;
  }

  private ready() {
    if (!this.state.paper) throw new Error('请装入热敏纸');
    if (this.state.open !== false) throw new Error('请合上纸仓盖');
  }

  async print(raster: Raster, progress: (value: number) => void, marginRows = 80) {
    const data = job(raster, marginRows);
    await this.refresh();
    this.ready();
    await this.exchange(15, async () => {
      let last = -1;
      for (let pos = 0; pos < data.length; pos += 20) {
        this.ready();
        await this.write(data.slice(pos, pos + 20));
        const percent = Math.floor(100 * Math.min(pos + 20, data.length) / data.length);
        if (percent !== last) progress(percent);
        last = percent;
      }
    });
  }
}

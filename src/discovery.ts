type Broadcast = { id: string; name?: string; advertisement: { localName?: string } };
type Scanner = {
  state(): Promise<string>;
  scan(): Promise<AsyncIterable<Broadcast> & { stop(): Promise<void> }>;
};

export async function discover(central: Scanner, onFound: (id: string, name: string) => void) {
  const state = await central.state();
  if (state === 'poweredOff') throw new Error('请先打开系统蓝牙');
  if (state === 'unauthorized') throw new Error('请在系统设置中允许蓝牙访问');
  if (state === 'unsupported') throw new Error('未找到可用的低功耗蓝牙适配器');
  const stream = await central.scan();
  const seen = new Set<string>();
  const stop = () => { void stream.stop(); };
  let timer = setTimeout(stop, 25000);
  try {
    for await (const item of stream) {
      const name = item.advertisement.localName || item.name;
      if ((name === 'XFPT01' || name === 'XFPT01A') && !seen.has(item.id)) {
        if (!seen.size) {
          clearTimeout(timer);
          timer = setTimeout(stop, 3500);
        }
        seen.add(item.id);
        onFound(item.id, name);
      }
    }
  } finally {
    clearTimeout(timer);
    await stream.stop();
  }
  if (!seen.size) throw new Error('未发现 XFPT01，请开机并断开其他设备');
}

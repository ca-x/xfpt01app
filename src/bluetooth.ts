import { Central, parseUuid, type ScanStream } from 'nsh-bluetooth';
import { NativeBluetooth } from 'nsh-bluetooth/native';
import { rustBackend } from 'nsh-bluetooth/rust';
import { deadline, Session, type Status } from './protocol';

async function find(stream: ScanStream) {
  for await (const item of stream) {
    const name = item.advertisement.localName || item.name;
    if (name === 'XFPT01' || name === 'XFPT01A') return item.id;
  }
  throw new Error('未发现打印机，请确认已开机');
}

export async function connect(update: (state: Status) => void, lost: () => void) {
  const permissions = new NativeBluetooth();
  if (await permissions.requestPermission() !== 'granted') throw new Error('请在系统设置中允许蓝牙访问');
  const central = new Central(rustBackend());
  const state = await central.state();
  if (state === 'poweredOff') throw new Error('请先打开系统蓝牙');
  const stream = await central.scan();
  const id = await deadline(find(stream), 25000, '未发现 XFPT01，请开机并断开其他设备').finally(() => stream.stop());
  const device = central.device(id);
  const session = new Session({ write: bytes => device.write('ff02', bytes, 'withResponse') }, update);
  let disposed = false;
  async function close() {
    if (disposed) return;
    disposed = true;
    session.close();
    await device.unsubscribe('ff03').catch(() => {});
    await device.disconnect().catch(() => {});
  }
  try {
    await device.connect({ timeout: 12000, maxAttempts: 1 });
    const services = await device.discoverServices();
    const chars = services.find(service => service.uuid === parseUuid('ff00'))?.characteristics;
    if (!chars?.some(item => item.uuid === parseUuid('ff02') && item.properties.write) ||
        !chars.some(item => item.uuid === parseUuid('ff03') && item.properties.notify)) {
      throw new Error('未找到 XFPT01 打印服务');
    }
    const events = await device.subscribe('ff03');
    async function watch() {
      for await (const event of events) {
        if (disposed) return;
        session.receive(event.value);
      }
    }
    void watch().catch(() => {}).then(() => {
      if (!disposed) { void close(); lost(); }
    });
    await session.refresh(true);
    return { session, close };
  } catch (error) {
    await close();
    throw error;
  }
}

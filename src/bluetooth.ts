import { Central, parseUuid } from 'nsh-bluetooth';
import { rustBackend } from 'nsh-bluetooth/rust';
import { deadline, Session, type Status } from './protocol';

export function adapter() {
  return new Central(rustBackend());
}

export async function connect(central: Central, id: string, update: (state: Status) => void, lost: () => void) {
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
    const services = await deadline(device.discoverServices(), 12000, '读取打印服务超时');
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

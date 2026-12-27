import { cleanup, computed, effect, Picker, signal } from 'nsh';
import { adapter, connect } from './bluetooth';
import { discover } from './discovery';
import type { Status } from './protocol';
import { preview, rasterize, type Raster, type Tone } from './raster';
import { renderPhoto, renderText } from './render';

function message(reason: unknown) {
  if (reason && typeof reason === 'object' && 'code' in reason) {
    switch (reason.code) {
      case 'ERR_BLUETOOTH_UNAUTHORIZED': return '请在系统设置中允许蓝牙访问';
      case 'ERR_BLUETOOTH_UNSUPPORTED': return '系统未提供可用的低功耗蓝牙服务，请检查蓝牙适配器和驱动';
      case 'ERR_BLUETOOTH_POWERED_OFF': return '请先打开系统蓝牙';
      case 'ERR_BLUETOOTH_CONNECT_FAILED': return '连接失败，请确认打印机未被其他设备占用';
      case 'ERR_BLUETOOTH_LOCATION_SERVICES_DISABLED': return '请打开系统定位服务后重新搜索';
    }
  }
  return reason instanceof Error ? reason.message : String(reason);
}

export function studio() {
  const mode = signal('text');
  const text = signal('');
  const size = signal('32');
  const tone = signal<Tone>('dither');
  const photo = signal<Uint8Array>();
  const choosing = signal(false);
  const output = signal<Raster>();
  const url = signal('');
  const renderError = signal('');
  const preparing = signal(false);
  const activity = signal<'idle' | 'scan' | 'connect' | 'print' | 'close'>('idle');
  const devices = signal<{value:string; title:string}[]>([]);
  const selected = signal('');
  const copies = signal('1');
  const margin = signal('10');
  const currentCopy = signal(1);
  let central: ReturnType<typeof adapter> | undefined;
  const progress = signal(0);
  const notice = signal('');
  const failure = signal('');
  const status = signal<Status>();
  const locked = computed(() => activity() !== 'idle');
  let connection: Awaited<ReturnType<typeof connect>> | undefined;
  let disposed = false;
  let polling = false;
  let generation = 0;

  effect(() => {
    const isText = mode() === 'text';
    const content = isText ? text() : '';
    const font = isText ? Number(size()) : 0;
    const gray = isText ? undefined : photo();
    const method = isText ? 'mono' : tone();
    let active = true;
    let objectUrl = '';
    output.set(undefined);
    url.set('');
    renderError.set('');
    notice.set('');
    preparing.set(Boolean(gray || content.trim()));
    if (!gray && !content.trim()) return;
    const timer = setTimeout(async () => {
      try {
        const values = gray ?? await renderText(content, font);
        if (!active) return;
        const result = rasterize(values, method);
        objectUrl = URL.createObjectURL(new Blob([preview(result)], { type: 'image/png' }));
        output.set(result);
        url.set(objectUrl);
      } catch (reason) {
        if (active) renderError.set(message(reason));
      } finally { if (active) preparing.set(false); }
    }, isText ? 240 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  async function choose() {
    if (choosing() || locked()) return;
    choosing.set(true);
    renderError.set('');
    try {
      const [picked] = await Picker.pickImages({ maxDimension: 2048 });
      if (picked) {
        const gray = await renderPhoto(picked);
        if (!disposed) photo.set(gray);
      }
    } catch (reason) {
      photo.set(undefined);
      renderError.set(message(reason));
    } finally { choosing.set(false); }
  }

  function detach() {
    generation++;
    const old = connection;
    connection = undefined;
    status.set(undefined);
    return old?.close();
  }

  async function scan() {
    if (locked() || connection) return;
    activity.set('scan');
    failure.set('');
    notice.set('');
    devices.set([]);
    selected.set('');
    try {
      central ??= adapter();
      await discover(central, (id, name) => {
        if (disposed) return;
        const suffix = id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
        devices.update(list => [...list, {value: id, title: `${name} · ${suffix}`}]);
      });
      const choices = devices();
      if (choices.length === 1) selected.set(choices[0].value);
    } catch (reason) { failure.set(message(reason)); }
    finally { activity.set('idle'); }
  }

  async function toggle() {
    if (locked()) return;
    if (!connection && !selected()) return scan();
    failure.set('');
    notice.set('');
    activity.set(connection ? 'close' : 'connect');
    try {
      if (connection) return await detach();
      const request = ++generation;
      central ??= adapter();
      const next = await connect(central, selected(), state => {
        if (generation === request && !disposed) status.set(state);
      }, () => {
        if (generation !== request || disposed) return;
        void detach();
        failure.set('蓝牙连接已断开');
      });
      if (disposed || request !== generation) await next.close();
      else connection = next;
    } catch (reason) {
      await detach();
      failure.set(message(reason));
    } finally { activity.set('idle'); }
  }

  let refresh: Promise<Status> | undefined;
  const interval = setInterval(async () => {
    const current = connection;
    if (disposed || !current || locked() || polling) return;
    polling = true;
    try {
      refresh = current.session.refresh(true);
      await refresh;
    } catch (reason) {
      if (connection === current) {
        failure.set(message(reason));
        await detach();
      }
    } finally { polling = false; refresh = undefined; }
  }, 10000);
  cleanup(() => { disposed = true; clearInterval(interval); void central?.stopScan(); void detach(); });

  const ready = computed(() => !!status()?.paper && status()?.open === false);
  const printable = computed(() => ready() && !!output() && !locked() && !choosing() && !preparing());
  async function print() {
    const current = connection, raster = output();
    if (!current || !raster || !printable()) return;
    const count = Number(copies());
    const extra = Number(margin()) * 8;
    currentCopy.set(1);
    activity.set('print');
    progress.set(0);
    failure.set('');
    notice.set('');
    try {
      await refresh;
      for (let copy = 1; copy <= count; copy++) {
        currentCopy.set(copy);
        progress.set(0);
        await current.session.print(raster, value => progress.set(value), extra);
      }
      notice.set(`已打印 ${count} 份`);
    } catch (reason) {
      failure.set(`第 ${currentCopy()} 份：${message(reason)}`);
      await detach();
    } finally { activity.set('idle'); }
  }
  return { mode, text, size, tone, photo, choosing, choose, output, url, preparing, renderError,
    devices, selected, scan, copies, margin, currentCopy,
    activity, progress, status, notice, failure, toggle, locked, printable, print };
}

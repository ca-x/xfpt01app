import { expect, open, test } from 'nsh/test';
import { report, Session } from './src/protocol';
import { discover } from './src/discovery';
import { rasterize, job, preview } from './src/raster';

test('搜索不需要独立授权接口，过滤无关设备并按标识去重', async () => {
  const found: string[] = [];
  let stopped = false;
  const scanner = {
    async state() { return 'on'; },
    async scan() {
      return {
        async *[Symbol.asyncIterator]() {
          yield {id:'first', advertisement:{localName:'XFPT01'}};
          yield {id:'first', name:'XFPT01', advertisement:{}};
          yield {id:'other', name:'XFPT01B', advertisement:{}};
          yield {id:'second', name:'XFPT01A', advertisement:{}};
        },
        async stop() { stopped = true; },
      };
    },
  };
  await discover(scanner, id => found.push(id));
  expect(found).toEqual(['first','second']);
  expect(stopped).toBe(true);
  await expect(discover({...scanner, state: async () => 'poweredOff'}, () => {})).rejects.toThrow('请先打开系统蓝牙');
});

test('纸张、盖子、固件与完成通知不能互相替代', () => {
  expect(report(new Uint8Array([26,7,4,0,2]))).toEqual({ firmware: '4.0.2' });
  expect(report(new Uint8Array([26,5,153]))).toEqual({ open: true });
  expect(report(new Uint8Array([26,6,136]))).toEqual({ paper: false });
  expect(report(new Uint8Array([1,1]))).toBe(undefined);
  expect(report(new Uint8Array([26,15,12]))).toBe(undefined);
});

test('384 点位序、跨字节高度和底部留白', () => {
  const gray = new Uint8Array(384 * 192).fill(255);
  gray[0] = gray[383] = 0;
  const raster = rasterize(gray, 'mono');
  const bytes = job(raster);
  expect(bytes.length).toBe(13073);
  expect(Array.from(bytes.slice(0,17))).toEqual([27,64,31,17,2,3,31,17,11,29,118,48,0,48,0,16,1]);
  expect(bytes[17]).toBe(128);
  expect(bytes[64]).toBe(1);
  expect(job(raster, 40).length).toBe(17 + 48 * 232);
  expect(Array.from(job(raster, 160).slice(15,17))).toEqual([96,1]);
  expect(() => job(raster, -1)).toThrow('底部留白超出范围');
  expect(preview(raster)[0]).toBe(137);
});

test('缺纸时不发送点阵', async () => {
  const commands: number[] = [];
  const session = new Session({ async write(bytes) {
    commands.push(bytes[2]);
    session.receive(new Uint8Array([1,1]));
    session.receive(new Uint8Array(bytes[2] === 17 ? [26,6,136] : [26,5,152]));
  }}, () => {});
  await expect(session.print({pixels: new Uint8Array(48).fill(1), rows:1}, () => {})).rejects.toThrow('请装入热敏纸');
  expect(commands).toEqual([17,18]);
});

test('分包写入只在收到设备完成通知后成功', async () => {
  const raster = { pixels: new Uint8Array(48).fill(1), rows: 1 };
  const sent: number[] = [];
  const session = new Session({ async write(bytes) {
    if (sent.length === 0 && bytes.length === 3) {
      session.receive(new Uint8Array(bytes[2] === 17 ? [26,6,137] : [26,5,152]));
    } else {
      if (bytes.length > 20) throw new Error('分包过长');
      sent.push(...bytes);
      session.receive(new Uint8Array([1,1]));
    }
  }}, () => {});
  let complete = false;
  let sentAll = () => {};
  const transmitted = new Promise<void>(resolve => { sentAll = resolve; });
  const printing = session.print(raster, percent => { if (percent === 100) sentAll(); }).then(() => { complete = true; });
  await Promise.race([transmitted, printing]);
  expect(complete).toBe(false);
  session.receive(new Uint8Array([26,15,12]));
  await printing;
  expect(sent).toEqual(Array.from(job(raster)));
}, 15000);

test('窄屏输入和照片选择取消', async () => {
  const app = await open('./App.tsx',{width:390,height:844});
  await app.waitFor('未连接');
  await app.waitFor('搜索打印机');
  await app.press('id:copies');
  await app.press('2 份');
  await app.waitFor('打印 2 份');
  await app.press('id:copies');
  await app.press('1 份');
  await app.press('id:margin');
  await app.press('15 mm');
  await app.waitFor('15 mm');
  await app.type('label:打印文字','试印');
  await app.press('大字');
  await app.press('小字');
  await app.press('标准');
  await app.press('照片');
  await app.press('黑白');
  await app.press('灰度网点');
  await app.press('选择照片');
  await app.waitFor('选择照片后预览');
  await app.press('文字');
  await app.waitFor('试印');
  await expect(app.press('label:打印一张')).rejects.toMatchObject({code:'ERR_NSH_TEST_DISABLED'});
});

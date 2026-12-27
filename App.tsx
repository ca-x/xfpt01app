import { computed, mount, Scroll, signal, Text, View } from 'nsh';
import { Button, Field, FieldLabel, Progress, Select, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, ToggleGroup, ToggleGroupItem } from 'nsh-ui';
import { Icon } from 'nsh-icon';
import { Bluetooth, ImagePlus, Printer, Type } from 'nsh-icon-lucide';
import { studio } from './src/studio';
import { Paper } from './src/ui/Paper';

const quantities = [1, 2, 3, 4, 5].map(count => ({value: String(count), title: `${count} 份`}));
const margins = [5, 10, 15, 20].map(mm => ({value: String(mm), title: `${mm} mm`}));

function App() {
  const model = studio();
  const width = signal(360);
  const wide = computed(() => width() >= 760);
  const sending = computed(() => model.activity() === 'print');
  const joining = computed(() => model.activity() === 'connect');
  const scanning = computed(() => model.activity() === 'scan');
  const selectedName = computed(() => model.devices().find(item => item.value === model.selected())?.title);
  const printLabel = computed(() => model.copies() === '1' ? '打印一张' : `打印 ${model.copies()} 份`);
  const state = computed(() => {
    const info = model.status();
    if (scanning()) return `正在搜索，已发现 ${model.devices().length} 台`;
    if (joining()) return '正在连接 XFPT01';
    if (!info) return '未连接';
    return `已连接  ·  ${info.paper ? '有纸' : '缺纸'}  ·  ${info.open ? '纸仓盖已打开' : '纸仓盖已合上'}`;
  });
  const hint = computed(() => {
    if (sending()) return `第 ${model.currentCopy()}/${model.copies()} 份 · ` + (model.progress() === 100 ? '等待打印完成' : `已发送 ${model.progress()}%`);
    if (scanning()) return '请保持打印机开机';
    if (!model.selected() && model.devices().length > 1) return '请选择要连接的打印机';
    if (model.activity() === 'close') return '正在断开';
    if (model.notice()) return model.notice();
    if (!model.status()) return '请先连接打印机';
    if (!model.status()?.paper) return '请装入热敏纸';
    if (model.status()?.open) return '请合上纸仓盖';
    return model.output() ? '可以打印' : '请准备打印内容';
  });
  return <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    onLayout={({bounds}) => width.set(bounds.size.width)}>
    <View class="flex-row items-center gap-3 px-5 py-4 border-b border-border">
      <Icon icon={Printer} size={24} class="text-primary" />
      <View class="flex-1 gap-1">
        <Text class="font-semibold text-[20px] text-foreground">口袋打印</Text>
        <Text class="text-[13px] text-muted-foreground">{state()}</Text>
      </View>
      <Button variant="outline" loading={joining() || scanning()} disabled={model.locked()} onPress={model.toggle}>
        <Icon icon={Bluetooth} />{model.status() ? '断开' : model.selected() ? '连接打印机' : '搜索打印机'}
      </Button>
    </View>
    <Scroll class="flex-1">
      <View class="p-5 gap-5">
        <If when={model.status() && !joining()}>
          <Text class="text-[13px] text-muted-foreground">{`${selectedName()}    固件 ${model.status()?.firmware}    电量读数 ${model.status()?.battery}`}</Text>
        </If>
        <If when={!model.status() && model.devices().length > 0}>
          <View class="flex-row items-center gap-3">
            <Select class="flex-1" items={model.devices()} value={model.selected() || null} disabled={model.locked()}
              placeholder="请选择打印机" accessibilityLabel="附近的打印机" onChange={({value}) => model.selected.set(value ?? '')} />
            <If when={model.selected()}><Button variant="ghost" disabled={model.locked()} onPress={model.scan}>重新搜索</Button></If>
          </View>
        </If>
        <View class={wide() ? 'flex-row items-start gap-6' : 'gap-5'}>
          <View style={{flex: wide() ? 1 : undefined}}>
            <Tabs value={model.mode()} onChange={({value}) => model.mode.set(value)} class="gap-5">
              <TabsList accessibilityLabel="打印内容">
                <TabsTrigger value="text" disabled={sending()}><Icon icon={Type} />文字</TabsTrigger>
                <TabsTrigger value="photo" disabled={sending()}><Icon icon={ImagePlus} />照片</TabsTrigger>
              </TabsList>
              <TabsContent value="text" class="gap-5">
                <Field disabled={sending()}>
                  <FieldLabel>打印文字</FieldLabel>
                  <Textarea value={model.text()} onChange={({value}) => model.text.set(value)} maxLength={500}
                    placeholder="输入文字，换行可另起一段" accessibilityLabel="打印文字" class="min-h-36 max-h-60" />
                </Field>
                <ToggleGroup variant="outline" accessibilityLabel="字号" value={[model.size()]}
                  onChange={({value}) => { if (value[0]) model.size.set(value[0]); }}>
                  <ToggleGroupItem disabled={sending()} value="24">小字</ToggleGroupItem>
                  <ToggleGroupItem disabled={sending()} value="32">标准</ToggleGroupItem>
                  <ToggleGroupItem disabled={sending()} value="44">大字</ToggleGroupItem>
                </ToggleGroup>
              </TabsContent>
              <TabsContent value="photo" class="gap-5">
                <Button variant="outline" disabled={sending()} loading={model.choosing()} onPress={model.choose}>
                  {model.photo() ? '更换照片' : '选择照片'}
                </Button>
                <ToggleGroup variant="outline" accessibilityLabel="照片效果" value={[model.tone()]}
                  onChange={({value}) => { if (value[0] === 'mono' || value[0] === 'dither') model.tone.set(value[0]); }}>
                  <ToggleGroupItem disabled={sending()} value="dither">灰度网点</ToggleGroupItem>
                  <ToggleGroupItem disabled={sending()} value="mono">黑白</ToggleGroupItem>
                </ToggleGroup>
              </TabsContent>
            </Tabs>
            <View class="flex-row gap-3 mt-5">
              <Field class="flex-1" disabled={sending()}>
                <FieldLabel>打印份数</FieldLabel>
                <Select items={quantities} value={model.copies()} accessibilityLabel="打印份数" triggerTestID="copies"
                  onChange={({value}) => { if (value) model.copies.set(value); }} />
              </Field>
              <Field class="flex-1" disabled={sending()}>
                <FieldLabel>底部留白</FieldLabel>
                <Select items={margins} value={model.margin()} accessibilityLabel="底部留白" triggerTestID="margin"
                  onChange={({value}) => { if (value) model.margin.set(value); }} />
              </Field>
            </View>
            <If when={model.renderError()}><Text class="mt-3 text-destructive text-[13px]">{model.renderError()}</Text></If>
          </View>
          <View style={{width: wide() ? Math.min(440, width() * 0.46) : undefined}}>
            <Paper url={model.url()} rows={model.output()?.rows ?? 0} margin={Number(model.margin())}
              width={Math.max(80, Math.min(384, wide() ? width() * 0.46 - 56 : width() - 96))}
              hint={model.preparing() ? '生成预览中' : model.mode() === 'text' ? '输入文字后预览' : '选择照片后预览'} />
          </View>
        </View>
      </View>
    </Scroll>
    <View class="border-t border-border p-4 gap-3 bg-card">
      <If when={sending()}><Progress value={model.progress()} accessibilityLabel="发送进度" /></If>
      <View class="flex-row gap-3 items-center">
        <View class="flex-1">
          <Text class={model.failure() ? 'text-destructive text-[13px]' : 'text-muted-foreground text-[13px]'}>{model.failure() || hint()}</Text>
        </View>
        <Button size="lg" disabled={!model.printable()} loading={sending()} onPress={model.print} accessibilityLabel={printLabel()}>
          <Icon icon={Printer} />{printLabel()}
        </Button>
      </View>
    </View>
  </View>;
}

mount(App);

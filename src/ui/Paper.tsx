import { Image, Text, View } from 'nsh';
import { Icon } from 'nsh-icon';
import { Printer } from 'nsh-icon-lucide';

export function Paper(props: { url: string; rows: number; width: number; margin: number; hint: string }) {
  return <View class="bg-muted rounded-(--radius) items-center gap-4 py-5 px-3">
    <View class="flex-row items-center justify-between w-full px-2">
      <Text class="text-foreground font-semibold text-[15px]">打印预览</Text>
      <Text class="text-muted-foreground text-[13px]">{props.rows ? `48 × ${Math.ceil(props.rows / 8) + props.margin} mm` : '48 mm'}</Text>
    </View>
    <View class="bg-paper items-center justify-center min-h-44" style={{width: props.width}}>
      <If when={props.url} else={<View class="items-center gap-3 px-3">
        <Icon icon={Printer} size={28} class="text-ink/60" />
        <Text class="text-[13px] text-ink/70">{props.hint}</Text>
      </View>}>
        <Image src={props.url} accessibilityLabel="黑白打印效果" fadeDuration={0}
          style={{width: props.width, height: props.rows * props.width / 384, objectFit: 'contain'}} />
        <View style={{height: props.width * props.margin / 48}} />
      </If>
    </View>
  </View>;
}

/**
 * dsh-prompt-scope — Client 入口。
 *
 * 在侧栏「插件」页本插件卡片的 `plugins.bundle.config` 槽位注册一个占位面板：
 * 点击已安装插件列表中的本插件卡片即进入该页，`summary` 是列表里的一句话简介。
 *
 * 后续实现（按 docs/requirements.md）：设置页三个页签、会话侧输入框按钮与会话面板、
 * 最终提示词预览。所有数据经 Host 的 `/api/prompt-scope` 获取，Client 不直接读文件。
 *
 * @module dsh-prompt-scope/client
 */
import { ID, NS } from "./consts.ts";
import { en, zh } from "./locale.ts";
import type { PluginContext, SlotProps } from "./types.ts";

/** 服务依赖：槽位注册表与 locale 服务。 */
const inject = ["slots", "locale"];

/** 列表里的一句话简介。 */
function Summary(props: SlotProps): string {
	return props.t("description");
}

/** 设置页占位。 */
function Panel(props: SlotProps) {
	return (
		<div className="dps-page">
			<h2>{props.t("title")}</h2>
			<p>{props.t("description")}</p>
			<p className="dps-placeholder">{props.t("placeholder")}</p>
		</div>
	);
}

/** 注册本地化文案与设置页条目。 */
function apply(ctx: PluginContext): void {
	ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${ID}: dictionaries`);
	ctx.effect(() => {
		ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register(
			{ name: "plugins.bundle.config", key: ID, locale: NS },
			(props) => (props.view === "summary" ? Summary(props) : <Panel {...props} />),
		));
	}, `${ID}: plugins.bundle.config registration`);
}

export { ID, apply, inject };

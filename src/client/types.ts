/**
 * Client 半的公共类型：槽位组件 props 与最小 ctx 形状。
 *
 * 不直接 import 宿主 client 包：这些类型只是本 bundle 与宿主服务之间的最小契约，
 * 由 loader 在运行时注入真实实现。
 *
 * @module dsh-prompt-scope/client/types
 */

/** 槽位组件的 props：`t` 由 locale 服务按当前语言注入。 */
export interface SlotProps {
	/** 取一条本地化文案；缺失时返回 key 本身。 */
	t: (key: string) => string;
	/** 视图：`summary` 是已安装插件列表里的简介行，`page` 是整页面板。 */
	view: "summary" | "page";
}

/** Client 插件 ctx 的最小形状（与宿主提供的服务对齐）。 */
export interface PluginContext {
	/** 注册随插件卸载自动撤销的副作用。 */
	effect(fn: () => void, label: string): void;
	/** 多语言服务。 */
	locale: {
		register(ns: string, dictionaries: Readonly<Record<string, Record<string, string>>>): void;
	};
	/** UI 槽位注册表。 */
	slots: {
		/** 等待某个槽位可用后执行注册。 */
		inject(name: string, fn: () => void): void;
		/** 注册槽位条目。 */
		register(options: { name: string; key: string; locale: string }, component: (props: SlotProps) => unknown): void;
	};
}

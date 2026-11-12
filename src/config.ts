/**
 * 插件配置。
 *
 * 规则：任何可能因部署而不同的值都必须是配置字段；默认值写在 schema 上，
 * 非法配置在插件加载期抛错（fail loudly），不要等到运行中才暴露。
 *
 * @module dsh-prompt-scope/config
 */
import Schema from "@deepseek-ai/schemastery";

/** 提示词注入方式：叠加在宿主既有提示词之后，或替换人设段。 */
export type PromptMode = "append" | "replace";

/** 插件配置：全部可调值集中于此。 */
export interface Config {
	/**
	 * 数据目录。留空表示 `$DSH_HOME/prompt-scope`。
	 * 必须是绝对路径；相对路径在加载期报错。
	 */
	storageDir: string;
	/** 提示词注入方式。 */
	promptMode: PromptMode;
	/** 是否向模型暴露 `pscope_*` 管理工具（默认关闭，写操作需审批）。 */
	exposeTools: boolean;
	/** 数据文件保留的备份份数。 */
	maxBackups: number;
	/** 只读模式：面板可查看，所有写操作被拒绝。 */
	locked: boolean;
	/** 预览时是否忽略宿主读取的 `AGENTS.md` 段落。 */
	ignoreAgentsMd: boolean;
}

/** Schemastery schema：Cordis 在加载期用它校验配置并填充默认值。 */
export const Config: Schema<Config> = Schema.object({
	storageDir: Schema.string().default(""),
	promptMode: Schema.union(["append", "replace"]).default("append"),
	exposeTools: Schema.boolean().default(false),
	maxBackups: Schema.number().default(5),
	locked: Schema.boolean().default(false),
	ignoreAgentsMd: Schema.boolean().default(true),
});

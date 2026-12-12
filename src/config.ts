/**
 * 插件配置。
 *
 * 规则：任何可能因部署而不同的值都必须是配置字段；默认值写在 schema 上，
 * 非法配置在插件加载期抛错（fail loudly），不要等到运行中才暴露。
 *
 * @module dsh-prompt-scope/config
 */
import { isAbsolute } from "node:path";
import Schema from "@deepseek-ai/schemastery";

/**
 * 提示词注入方式：都以 `prompt-scope:profile`（order 3050）插入自己的段，
 * 并按需要遮蔽宿主 persona 前缀（order 0）/ 后缀（order 10200）。
 * `replace` 是旧数据里 `replace-both` 的同义词，加载时迁移，不参与新写入。
 */
export type PromptMode = "append" | "replace-prefix" | "replace-suffix" | "replace-both";

/** 插件配置：全部可调值集中于此。 */
export interface Config {
	/**
	 * 数据目录。留空表示 `$DSH_HOME/prompt-scope`。
	 * 必须是绝对路径；相对路径在加载期报错。
	 */
	storageDir: string;
	/** 提示词注入方式（无人设档案时作为默认）。 */
	promptMode: PromptMode;
	/** 是否向模型暴露 `pscope_*` 管理工具（默认关闭，写操作需审批）。 */
	exposeTools: boolean;
	/** 数据文件保留的备份份数。 */
	maxBackups: number;
	/** 只读模式：面板可查看，所有写操作被拒绝。 */
	locked: boolean;
	/**
	 * 已废弃：指令文件改用独立的「预览指令」（`preview.instructions`），
	 * 系统提示词预览只含 system 段，不再混入 `AGENTS.md`。
	 *
	 * 字段保留是为了兼容已有 profile 配置；当前实现不读取它。
	 */
	ignoreAgentsMd: boolean;
	/** 会话状态缓存条数上限（LRU）。 */
	sessionCacheMax: number;
	/** 从技能目录中排除的来源（如 user-agents）。 */
	disabledSkillSources: string[];
	/** 从模型可见指令中排除的指令来源（如 user-dsh、project）。 */
	disabledInstructionSources: string[];
	/** 新建会话时最多等待多少毫秒的会话前选择（pending 记录过期时间）。 */
	pendingSelectionTtlMs: number;
	/** 追加的用户技能目录（绝对路径；按自定义来源 openai-custom 处理）。 */
	extraSkillRoots: string[];
	/** 追加的指令文件目录（绝对路径；读取其中 AGENTS.md / CLAUDE.md，不递归）。 */
	extraAgentsRoots: string[];
}

/** Schemastery schema：Cordis 在加载期用它校验配置并填充默认值。 */
export const Config: Schema<Config> = Schema.object({
	storageDir: Schema.string().default(""),
	promptMode: Schema.union(["append", "replace-prefix", "replace-suffix", "replace-both"]).default("append"),
	exposeTools: Schema.boolean().default(false),
	maxBackups: Schema.natural().default(5),
	locked: Schema.boolean().default(false),
	ignoreAgentsMd: Schema.boolean().default(true),
	sessionCacheMax: Schema.natural().default(200),
	disabledSkillSources: Schema.array(String).default([]),
	disabledInstructionSources: Schema.array(String).default([]),
	pendingSelectionTtlMs: Schema.natural().default(120_000),
	extraSkillRoots: Schema.array(String).default([]),
	extraAgentsRoots: Schema.array(String).default([]),
});

/** 校验配置边界；非法值在加载期抛错。 */
export function assertConfig(config: Config): void {
	if (!Number.isInteger(config.maxBackups) || config.maxBackups < 0 || config.maxBackups > 100) {
		throw new Error(`[prompt-scope] maxBackups 必须是 0..100 的整数，收到：${String(config.maxBackups)}`);
	}
	if (!Number.isInteger(config.sessionCacheMax) || config.sessionCacheMax < 1) {
		throw new Error(`[prompt-scope] sessionCacheMax 必须是正整数，收到：${String(config.sessionCacheMax)}`);
	}
	if (!Number.isInteger(config.pendingSelectionTtlMs) || config.pendingSelectionTtlMs < 0) {
		throw new Error(`[prompt-scope] pendingSelectionTtlMs 必须是非负整数，收到：${String(config.pendingSelectionTtlMs)}`);
	}
	for (const root of config.extraSkillRoots) {
		if (!isAbsolute(root)) {
			throw new Error(`[prompt-scope] extraSkillRoots 必须是绝对路径，收到：${root}`);
		}
	}
	for (const root of config.extraAgentsRoots) {
		if (!isAbsolute(root)) {
			throw new Error(`[prompt-scope] extraAgentsRoots 必须是绝对路径，收到：${root}`);
		}
	}
}

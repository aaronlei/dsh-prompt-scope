/**
 * 卡片文案：中文与英文两套，注册在 `dshPromptScope` 命名空间下。
 *
 * 当前只有骨架所需文案；功能实现时按需求书补充，并保持两种语言 key 完全一致。
 *
 * @module dsh-prompt-scope/client/locale
 */

/** 中文文案。 */
export const zh: Record<string, string> = {
	title: "提示词与能力作用域",
	description: "按会话选择模型收到的系统提示词、技能与 MCP。",
	placeholder: "功能实现中：提示词库、预设与作用域管理将在此面板提供。",
};

/** 英文文案。 */
export const en: Record<string, string> = {
	title: "Prompt & capability scope",
	description: "Choose the system prompt, skills and MCP each conversation receives.",
	placeholder: "In progress: prompt library, presets and scope management will live here.",
};

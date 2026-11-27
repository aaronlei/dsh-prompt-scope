/**
 * 运行时通用工具：错误归一、token 估算与模板渲染。
 *
 * @module dsh-prompt-scope/runtime/util
 */
/** 取错误消息文本。 */
export function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	return String(error);
}

/**
 * 估算 token 数：ASCII 约 4 字符/token，非 ASCII 约 1 字符/token。
 * 仅用于面板展示，不作为计费依据。
 */
export function estimateTokens(text: string): number {
	let ascii = 0;
	let wide = 0;
	for (const char of text) {
		if (char.codePointAt(0)! > 0x7f) wide += 1;
		else ascii += 1;
	}
	return Math.ceil(ascii / 4 + wide);
}

/** 模板变量表。 */
export interface TemplateVars {
	cwd: string;
	model: string;
	provider: string;
	session: string;
	workspace: string;
	date: string;
}

/**
 * 替换 `{{var}}` 模板变量；未知变量原样保留，不抛错。
 *
 * @param body - 原始模板。
 * @param vars - 变量值。
 * @returns 渲染后的文本。
 */
export function renderTemplate(body: string, vars: TemplateVars): string {
	return body.replaceAll(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g, (match, name: string) => {
		const value = (vars as unknown as Record<string, string>)[name];
		return typeof value === "string" ? value : match;
	});
}


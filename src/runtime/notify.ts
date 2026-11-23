/**
 * 浏览器端技能目录失效通知。
 *
 * DSH 0.2.2 的 Web Client `ui-skill` 按 sessionId 缓存 `skills/list` 结果
 * （`/` 技能菜单与 `/name` 高亮都读这份缓存），只监听三个失效信号：
 * `agent-preset/selected`、`plugin-manager/changed` 与 `connection/reset`。
 * 本插件没有专属失效通道，因此保存会话能力后复用其中唯一按会话生效的
 * `agent-preset/selected`：它只丢弃该会话的目录缓存，不写会话历史，也不改变
 * 真实的 Agent 预设。没有这一步，浏览器侧会一直展示保存前的技能名单，直到刷新页面。
 *
 * @module dsh-prompt-scope/runtime/notify
 */
import type { Context } from "@deepseek-ai/cordis";
import { errorMessage } from "./util.ts";

/** 宿主事件名；`@deepseek-ai/dsh-api-remotes` 会把它转发给已连接的浏览器。 */
export const CLIENT_SKILL_CATALOG_EVENT = "agent-preset/selected";

/** 只需要 `emit` 的最小上下文形状，避免为一个事件引入宿主内部包的类型依赖。 */
interface EmitterLike {
	emit(event: string, ...args: unknown[]): void;
}

/**
 * 让浏览器端丢弃某会话缓存的技能目录。
 *
 * @param ctx - 插件上下文。
 * @param sessionId - 会话标识，与 `skills/list` 的缓存键一致。
 * @param planId - 当前生效能力方案；仅用于满足事件形状（空串＝未绑定）。
 * @param logger - 通知失败时记录警告，不影响保存结果。
 */
export function invalidateClientSkillCatalog(
	ctx: Context,
	sessionId: string,
	planId: string | null,
	logger: { warn(message: string): void },
): void {
	try {
		(ctx as unknown as EmitterLike).emit(CLIENT_SKILL_CATALOG_EVENT, sessionId, planId ?? "");
	}
	catch (error) {
		logger.warn(`[prompt-scope] 通知前端刷新技能目录失败：${errorMessage(error)}`);
	}
}

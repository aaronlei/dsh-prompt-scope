/**
 * 会话面板的跨槽位开关状态。
 *
 * `conversation.input.left`（入口按钮）与 `shell.overlay`（浮层本体）是两次独立注册、
 * 独立渲染的槽位组件，需要共享"当前打开了哪个会话的面板"。状态放在模块级变量中，
 * 通过订阅通知两边的 React 组件更新；随插件 bundle 卸载自然消失。
 *
 * 浮层挂在 `shell.overlay`（root 作用域的 frame-wide floating layer），
 * 不受 composer 祖先 containing block 影响，`position: fixed` 相对视口定位。
 *
 * @module dsh-prompt-scope/client/panel-state
 */
import { useEffect, useState } from "react";

/** 监听器集合。 */
const listeners = new Set<() => void>();

/** 当前打开面板的会话标识；同一时刻最多一个。 */
let activeSessionId: string | undefined;

/** 通知所有订阅者（复制一份，允许回调内反订阅）。 */
function notify(): void {
	for (const listener of [...listeners]) listener();
}

/** 订阅开关变化。 */
export function subscribePanelState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 当前打开面板的会话标识。 */
export function activePanelSession(): string | undefined {
	return activeSessionId;
}

/** 打开某会话的面板。 */
export function openPanel(sessionId: string): void {
	if (activeSessionId === sessionId) return;
	activeSessionId = sessionId;
	notify();
}

/** 关闭面板。 */
export function closePanel(): void {
	if (activeSessionId === undefined) return;
	activeSessionId = undefined;
	notify();
}

/** 切换某会话面板。 */
export function togglePanel(sessionId: string): void {
	if (activeSessionId === sessionId) closePanel();
	else openPanel(sessionId);
}

/** 订阅当前打开面板的会话标识。 */
export function useActivePanel(): { sessionId: string | undefined; close: () => void } {
	const [sessionId, setSessionId] = useState<string | undefined>(activeSessionId);
	useEffect(() => {
		const sync = (): void => setSessionId(activeSessionId);
		sync();
		return subscribePanelState(sync);
	}, []);
	return { sessionId, close: closePanel };
}

/**
 * 组件内绑定某会话的面板开关。
 *
 * @param sessionId - 会话标识；`undefined` 时恒为关闭且不可改。
 * @returns `[open, setOpen]`。
 */
export function usePanelOpen(sessionId: string | undefined): [boolean, (open: boolean) => void] {
	const [open, setOpen] = useState(() => (sessionId === undefined ? false : activeSessionId === sessionId));
	useEffect(() => {
		if (sessionId === undefined) return;
		const sync = (): void => setOpen(activeSessionId === sessionId);
		sync();
		return subscribePanelState(sync);
	}, [sessionId]);
	return [
		open,
		(next: boolean) => {
			if (sessionId === undefined) return;
			if (next) openPanel(sessionId);
			else closePanel();
		},
	];
}

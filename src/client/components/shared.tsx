/**
 * 组件共用的基础件：异步加载 hook、API 结果归一化、按钮/表单/模态框等原生元素封装。
 *
 * 全部基于原生 HTML 元素 + 内联 className（样式集中在 `styles.ts`），不依赖宿主
 * `dsh-client-ui-primitives`，避免 baseline 之外的模块依赖。
 *
 * @module dsh-prompt-scope/client/components/shared
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { errorText, getLockSnapshot, ping, subscribeLock } from "../api.ts";
import type { ApiFailure, ApiResult } from "../api.ts";
import type { Translate } from "../types.ts";

/** 异步数据加载状态。 */
export interface AsyncState<T> {
	/** 成功时的数据；加载中或失败时为 `undefined`。 */
	data: T | undefined;
	/** 失败信息；成功时为 `undefined`。 */
	error: string | undefined;
	/** 是否正在加载。 */
	loading: boolean;
	/** 重新加载。 */
	reload: () => void;
}

/**
 * 按依赖重新执行一次异步加载。
 *
 * @param loader - 产生数据的异步函数（调用方用 `useCallback` 固定，deps 由本 hook 驱动）。
 * @param deps - 触发重新加载的依赖列表。
 */
export function useAsync<T>(loader: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
	const [state, setState] = useState<{ data: T | undefined; error: string | undefined; loading: boolean }>({
		data: undefined,
		error: undefined,
		loading: true,
	});
	const [revision, setRevision] = useState(0);
	useEffect(() => {
		let alive = true;
		setState((previous) => ({ data: previous.data, error: undefined, loading: true }));
		loader().then(
			(data) => {
				if (alive) setState({ data, error: undefined, loading: false });
			},
			(error: unknown) => {
				if (alive) setState({ data: undefined, error: errorText(error), loading: false });
			},
		);
		return () => {
			alive = false;
		};
	}, [...deps, revision]);
	const reload = useCallback(() => setRevision((value) => value + 1), []);
	return { ...state, reload };
}

/** 判断明显的绝对路径（前端预检；最终以 Host 校验为准）。 */
export function isAbsolutePath(value: string): boolean {
	return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
}

/** 调用 op 并在失败时回调；成功返回展开的响应，失败返回 `undefined`。 */
export async function callApi<T>(
	work: Promise<ApiResult<T>>,
	onFailure: (failure: ApiFailure) => void,
): Promise<({ ok: true } & T) | undefined> {
	let result: ApiResult<T>;
	try {
		result = await work;
	}
	catch (error) {
		onFailure({ ok: false, code: "network", error: errorText(error) });
		return undefined;
	}
	if (result.ok) return result;
	onFailure(result);
	return undefined;
}

/** 把 API 失败码翻成用户可读文案；已知码用本地文案，其余附 Host 原文。 */
export function failureText(failure: ApiFailure, t: Translate): string {
	switch (failure.code) {
		case "network":
			return t("error.network");
		case "locked":
			return t("error.locked");
		case "bad-request":
			return failure.error === "" ? t("error.badRequest") : `${t("error.badRequest")} ${failure.error}`;
		case "not-found":
			return t("error.notFound");
		case "bad-response":
			return t("error.badResponse");
		case "internal":
			return failure.error === "" ? t("error.internal") : `${t("error.internal")} ${failure.error}`;
		case "conflict":
			return t("error.conflict");
		case "not-active":
			return t("error.notActive");
		case "not-bound":
			return t("error.notBound");
		case "unknown-op":
			return t("error.unknownOp");
		default:
			return failure.error !== "" ? failure.error : t("error.unknown");
	}
}

/** 格式化 ISO 时间；非法值原样返回。 */
export function formatTime(iso: string | undefined, t: Translate): string {
	if (iso === undefined || iso === "") return t("unknown");
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return date.toLocaleString();
}

/** 提交前从输入框文本提取标签：逗号/空白分隔，去重去空。提示词与能力方案共用。 */
export function parseTags(text: string): string[] {
	const seen = new Set<string>();
	for (const piece of text.split(/[,，\s]+/)) {
		const tag = piece.trim();
		if (tag !== "") seen.add(tag);
	}
	return [...seen];
}

/** 把标签数组还原成输入框文本。 */
export function tagsToText(tags: readonly string[]): string {
	return tags.join(", ");
}

/**
 * 列表搜索的匹配口径：多字段换行拼接后做不区分大小写的子串匹配。
 *
 * 提示词库与能力方案共用，避免两页的搜索行为（大小写、空关键字）各写一套。
 *
 * @param keyword - 搜索框原文；空串视为全部命中。
 * @param fields - 参与匹配的字段（名称、描述、标签…）。
 */
export function matchesKeyword(keyword: string, ...fields: readonly string[]): boolean {
	const needle = keyword.trim().toLowerCase();
	if (needle === "") return true;
	return fields.join("\n").toLowerCase().includes(needle);
}

/** 复制文本到剪贴板；不支持时抛错由调用方提示。 */
export async function copyText(text: string): Promise<void> {
	if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
		await navigator.clipboard.writeText(text);
		return;
	}
	throw new Error("clipboard unavailable");
}

/** 触发浏览器下载一个 JSON 文件。 */
export function downloadJson(filename: string, value: unknown): void {
	const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
}

/** 读取用户选择的 JSON 文件。 */
export async function readJsonFile(file: File): Promise<unknown> {
	return JSON.parse(await file.text()) as unknown;
}

/** 轻量 toast：显示一条消息并在数秒后自动消失。 */
export function useToast(): [string | undefined, (message: string) => void] {
	const [message, setMessage] = useState<string | undefined>(undefined);
	useEffect(() => {
		if (message === undefined) return;
		const timer = setTimeout(() => setMessage(undefined), 4000);
		return () => clearTimeout(timer);
	}, [message]);
	const show = useCallback((next: string) => setMessage(next), []);
	return [message, show];
}

/** 只读状态探测：多个组件共享同一次 ping，结果写入 api 模块级快照。 */
let lockProbe: Promise<void> | undefined;

/** 触发一次探测（已有快照或正在探测时跳过）。 */
function ensureLockProbed(): void {
	if (getLockSnapshot() !== undefined || lockProbe !== undefined) return;
	lockProbe = ping().then(
		() => {
			lockProbe = undefined;
		},
		() => {
			lockProbe = undefined;
		},
	);
}

/**
 * 组件内读取 Host 的只读（locked）状态。
 *
 * @returns `true` 表示 Host 处于 locked 模式，所有写按钮应禁用。
 */
export function useLocked(): boolean {
	const [locked, setLocked] = useState(() => getLockSnapshot() === true);
	useEffect(() => {
		const sync = (): void => setLocked(getLockSnapshot() === true);
		sync();
		ensureLockProbed();
		return subscribeLock(sync);
	}, []);
	return locked;
}

/** 按钮。 */
export function Button(props: {
	children: ReactNode;
	onClick?: () => void;
	variant?: "default" | "primary" | "danger" | "ghost";
	size?: "md" | "small" | "tiny";
	disabled?: boolean;
	title?: string;
	type?: "button" | "submit";
}): ReactNode {
	const classes = ["dps-btn"];
	if (props.variant === "primary") classes.push("dps-btnPrimary");
	if (props.variant === "danger") classes.push("dps-btnDanger");
	if (props.variant === "ghost") classes.push("dps-btnGhost");
	if (props.size === "small") classes.push("dps-btnSmall");
	if (props.size === "tiny") classes.push("dps-btnTiny");
	return (
		<button
			type={props.type ?? "button"}
			className={classes.join(" ")}
			onClick={props.onClick}
			disabled={props.disabled === true}
			title={props.title}
		>
			{props.children}
		</button>
	);
}

/**
 * 区块的展开/收起按钮：`▸ 展开` / `▾ 收起`（`all` 时换成「全部」文案）。
 *
 * 两个预览弹窗里的几处折叠共用，箭头方向与文案只此一份，避免各处写法漂移。
 */
export function ExpandButton(props: {
	t: Translate;
	/** 当前是否已展开；决定箭头方向与文案。 */
	open: boolean;
	onToggle: () => void;
	/** 一次控制整组时用「全部展开 / 全部收起」文案。 */
	all?: boolean;
	size?: "small" | "tiny";
	title?: string;
}): ReactNode {
	const label = props.all
		? (props.open ? props.t("preview.collapseAll") : props.t("preview.expandAll"))
		: (props.open ? props.t("preview.collapse") : props.t("preview.expand"));
	return (
		<Button size={props.size ?? "small"} onClick={props.onToggle} title={props.title}>
			{`${props.open ? "▾" : "▸"} ${label}`}
		</Button>
	);
}

/** 单行文本输入。 */
export function TextInput(props: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	disabled?: boolean;
	type?: "text" | "password" | "url";
	className?: string;
}): ReactNode {
	return (
		<input
			type={props.type ?? "text"}
			className={props.className === undefined ? "dps-input" : `dps-input ${props.className}`}
			value={props.value}
			placeholder={props.placeholder}
			disabled={props.disabled === true}
			onChange={(event) => props.onChange(event.target.value)}
		/>
	);
}

/** 多行文本输入。 */
export function TextArea(props: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	rows?: number;
	disabled?: boolean;
}): ReactNode {
	return (
		<textarea
			className="dps-textarea"
			value={props.value}
			rows={props.rows ?? 6}
			placeholder={props.placeholder}
			disabled={props.disabled === true}
			onChange={(event) => props.onChange(event.target.value)}
		/>
	);
}

/** 下拉选择。 */
export function Select(props: {
	value: string;
	onChange: (value: string) => void;
	children: ReactNode;
	disabled?: boolean;
	title?: string;
}): ReactNode {
	return (
		<select
			className="dps-select"
			value={props.value}
			title={props.title}
			disabled={props.disabled === true}
			onChange={(event) => props.onChange(event.target.value)}
		>
			{props.children}
		</select>
	);
}

/** 带标签与提示的表单行。 */
export function Field(props: { label: string; hint?: string; children: ReactNode }): ReactNode {
	return (
		<div className="dps-field">
			<span className="dps-label">{props.label}</span>
			{props.children}
			{props.hint === undefined ? null : <span className="dps-hint">{props.hint}</span>}
		</div>
	);
}

/** 复选框行。 */
export function Checkbox(props: {
	checked: boolean;
	onChange: (checked: boolean) => void;
	label: ReactNode;
	disabled?: boolean;
	title?: string;
	/** 部分选中：显示为不定的第三态（点一下按“全选”处理）。 */
	indeterminate?: boolean;
}): ReactNode {
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (input.current !== null) input.current.indeterminate = props.indeterminate === true;
	}, [props.indeterminate]);
	return (
		<label className="dps-check" title={props.title}>
			<input
				ref={input}
				type="checkbox"
				checked={props.checked}
				disabled={props.disabled === true}
				onChange={(event) => props.onChange(event.target.checked)}
			/>
			<span className="dps-checkName">{props.label}</span>
		</label>
	);
}

/** 各管理页签共用的内容容器，统一主题变量与纵向间距。 */
export function TabPage(props: { children: ReactNode }): ReactNode {
	return <div className="dps-root dps-stack dps-tabPage">{props.children}</div>;
}

/** 简单加载提示。 */
export function Loading(props: { t: Translate }): ReactNode {
	return <div className="dps-empty">{props.t("loading")}</div>;
}

/** 错误提示。 */
export function ErrorNotice(props: { message: string }): ReactNode {
	return <div className="dps-error" role="alert">{props.message}</div>;
}

/** 空状态。 */
export function EmptyState(props: { title: string; hint?: string }): ReactNode {
	return (
		<div className="dps-empty">
			{props.title}
			{props.hint === undefined ? null : <span className="dps-emptyHint">{props.hint}</span>}
		</div>
	);
}

/**
 * 模态框外壳：固定定位覆盖层 + 居中面板，Esc 关闭。
 *
 * 说明：用 React 组件树内的 fixed 容器而非 portal——bundle 只允许 baseline 的
 * `react` / `react/jsx-runtime`，不能引入 `react-dom`。
 */
export function Modal(props: {
	open: boolean;
	title: string;
	onClose: () => void;
	children: ReactNode;
	footer?: ReactNode;
	/** 附加到面板上的类名（如 `dps-modalPreview` 给长文本预览统一放宽面板）。 */
	className?: string;
}): ReactNode {
	const { open, onClose } = props;
	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open, onClose]);
	if (!open) return null;
	const panelClass = props.className === undefined ? "dps-modal" : `dps-modal ${props.className}`;
	return (
		<div
			className="dps-modalBackdrop"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className={panelClass} role="dialog" aria-modal="true" aria-label={props.title}>
				<div className="dps-modalHead">
					<h3 className="dps-modalTitle">{props.title}</h3>
					<button type="button" className="dps-closeIcon" aria-label={props.title} onClick={onClose}>
						×
					</button>
				</div>
				<div className="dps-modalBody">{props.children}</div>
				{props.footer === undefined ? null : <div className="dps-modalFooter">{props.footer}</div>}
			</div>
		</div>
	);
}

/** 二次确认对话框。 */
export function ConfirmDialog(props: {
	open: boolean;
	title: string;
	message: string;
	confirmLabel: string;
	cancelLabel: string;
	danger?: boolean;
	busy?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}): ReactNode {
	return (
		<Modal
			open={props.open}
			title={props.title}
			onClose={props.onCancel}
			footer={(
				<>
					<Button onClick={props.onCancel} disabled={props.busy === true}>{props.cancelLabel}</Button>
					<Button
						variant={props.danger === true ? "danger" : "primary"}
						onClick={props.onConfirm}
						disabled={props.busy === true}
					>
						{props.busy === true ? "…" : props.confirmLabel}
					</Button>
				</>
			)}
		>
			<p style={{ margin: 0 }}>{props.message}</p>
		</Modal>
	);
}

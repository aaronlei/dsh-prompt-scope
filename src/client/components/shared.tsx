/**
 * 组件共用的基础件：异步加载 hook、API 结果归一化、按钮/表单/模态框等原生元素封装。
 *
 * 全部基于原生 HTML 元素 + 内联 className（样式集中在 `styles.ts`），不依赖宿主
 * `dsh-client-ui-primitives`，避免 baseline 之外的模块依赖。
 *
 * @module dsh-prompt-scope/client/components/shared
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { errorText, getLockSnapshot, ping, subscribeLock } from "../api.ts";
import type { ApiFailure, ApiResult } from "../api.ts";
import type { Translate } from "../types.ts";

/** 界面统一使用的线性图标名。 */
export type IconName =
	| "search"
	| "plus"
	| "refresh"
	| "import"
	| "export"
	| "edit"
	| "copy"
	| "trash"
	| "restore"
	| "preview"
	| "close"
	| "chevron"
	| "check"
	| "alert"
	| "info"
	| "external"
	| "prompt"
	| "plan"
	| "scope"
	| "instruction"
	| "skill"
	| "mcp"
	| "archive"
	| "folder"
	| "sparkle";

/**
 * 图标路径表：统一 16×16 线性风格，由 {@link Icon} 以 currentColor 描边。
 *
 * 全部内联，不引入图标库——client bundle 只允许 baseline 的 React 模块。
 */
const ICONS: Record<IconName, ReactNode> = {
	search: (
		<>
			<circle cx="7" cy="7" r="4.1" />
			<path d="M10.1 10.1 13.5 13.5" />
		</>
	),
	plus: <path d="M8 3v10M3 8h10" />,
	refresh: (
		<>
			<path d="M13 8a5 5 0 1 1-1.5-3.55" />
			<path d="M12.8 2.4v3.2H9.6" />
		</>
	),
	import: (
		<>
			<path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7" />
			<path d="M3 12.5h10" />
		</>
	),
	export: (
		<>
			<path d="M8 10.5V3M4.8 6.2 8 3l3.2 3.2" />
			<path d="M3 12.5h10" />
		</>
	),
	edit: <path d="M10.4 2.6a1.4 1.4 0 0 1 2 2L5 12H2.8v-2.2l7.6-7.2Z" />,
	copy: (
		<>
			<rect x="5.5" y="5.5" width="8" height="8" rx="1.4" />
			<path d="M10.5 5.5v-1a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 11h1" />
		</>
	),
	trash: (
		<>
			<path d="M2.8 4.5h10.4M6.2 4.5V3h3.6v1.5M4 4.5l.7 8.2h6.6l.7-8.2" />
			<path d="M6.6 7v3.2M9.4 7v3.2" />
		</>
	),
	restore: (
		<>
			<path d="M3 8a5 5 0 1 0 1.5-3.55" />
			<path d="M3.2 2.4v3.2h3.2" />
		</>
	),
	preview: (
		<>
			<path d="M1.8 8S4.2 3.8 8 3.8 14.2 8 14.2 8 11.8 12.2 8 12.2 1.8 8 1.8 8Z" />
			<circle cx="8" cy="8" r="1.9" />
		</>
	),
	close: <path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6" />,
	chevron: <path d="m5.5 6.2 2.5 2.6 2.5-2.6" />,
	check: <path d="m3.2 8.4 3 3 6.4-6.6" />,
	alert: (
		<>
			<path d="M8 2.2 14.4 13H1.6L8 2.2Z" />
			<path d="M8 6.2v3.2M8 11.4v.01" />
		</>
	),
	info: (
		<>
			<circle cx="8" cy="8" r="5.8" />
			<path d="M8 7.4v3.2M8 5.3v.01" />
		</>
	),
	external: <path d="M9.5 2.8h3.7v3.7M13.2 2.8 7.4 8.6M12 9.6v2.9a1.2 1.2 0 0 1-1.2 1.2H3.5a1.2 1.2 0 0 1-1.2-1.2V4.9a1.2 1.2 0 0 1 1.2-1.2h2.9" />,
	prompt: (
		<>
			<path d="M3 2.6h7.2A1.8 1.8 0 0 1 12 4.4v9H4.4A1.4 1.4 0 0 1 3 12V2.6Z" />
			<path d="M5.2 5.4h4.4M5.2 8h4.4M5.2 10.6h2.6" />
		</>
	),
	plan: (
		<>
			<path d="M8 1.8 14 5 8 8.2 2 5l6-3.2Z" />
			<path d="M2 8.2 8 11.4l6-3.2M2 11.2 8 14.4l6-3.2" />
		</>
	),
	scope: (
		<>
			<circle cx="8" cy="8" r="5.6" />
			<circle cx="8" cy="8" r="2.2" />
			<path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15" />
		</>
	),
	instruction: (
		<>
			<path d="M3.4 2.4h6.2l3 3v8.2H3.4V2.4Z" />
			<path d="M9.4 2.6v3.2h3.2M5.4 8.6h5M5.4 11h3.2" />
		</>
	),
	skill: (
		<>
			<path d="M8 2.2 9.7 5.6l3.7.5-2.7 2.6.7 3.7L8 10.7l-3.4 1.7.7-3.7L2.6 6.1l3.7-.5L8 2.2Z" />
		</>
	),
	mcp: (
		<>
			<rect x="2.4" y="2.4" width="4.4" height="4.4" rx="1" />
			<rect x="9.2" y="2.4" width="4.4" height="4.4" rx="1" />
			<rect x="2.4" y="9.2" width="4.4" height="4.4" rx="1" />
			<rect x="9.2" y="9.2" width="4.4" height="4.4" rx="1" />
		</>
	),
	archive: (
		<>
			<rect x="2.2" y="3" width="11.6" height="3.2" rx="0.9" />
			<path d="M3.2 6.2v6.6h9.6V6.2M6.4 8.6h3.2" />
		</>
	),
	folder: <path d="M2.2 4.2a1.2 1.2 0 0 1 1.2-1.2h2.6l1.2 1.4h4.6a1.2 1.2 0 0 1 1.2 1.2v5.8a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V4.2Z" />,
	sparkle: <path d="M8 1.6 9.4 6.6 14.4 8 9.4 9.4 8 14.4 6.6 9.4 1.6 8l5-1.4L8 1.6Z" />,
};

/** 线性图标：颜色跟随 currentColor，尺寸默认 16。 */
export function Icon(props: { name: IconName; size?: number; className?: string }): ReactNode {
	const size = props.size ?? 16;
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.35"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={props.className === undefined ? "dps-ico" : `dps-ico ${props.className}`}
		>
			{ICONS[props.name]}
		</svg>
	);
}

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
 * 人设档案与能力方案共用，避免两页的搜索行为（大小写、空关键字）各写一套。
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

/** 纯图标按钮：必须提供可读标签（title 同时作为提示与无障碍名）。 */
export function IconButton(props: {
	icon: IconName;
	label: string;
	onClick?: () => void;
	disabled?: boolean;
	/** 危险操作：hover 变红。 */
	danger?: boolean;
	/** 当前处于激活态（如展开）。 */
	active?: boolean;
	size?: number;
}): ReactNode {
	const classes = ["dps-iconBtn"];
	if (props.danger === true) classes.push("dps-iconBtnDanger");
	if (props.active === true) classes.push("dps-iconBtnActive");
	return (
		<button
			type="button"
			className={classes.join(" ")}
			title={props.label}
			aria-label={props.label}
			disabled={props.disabled === true}
			onClick={props.onClick}
		>
			<Icon name={props.icon} size={props.size ?? 16} />
		</button>
	);
}

/** 状态徽章；`tone` 决定语义配色。 */
export function Badge(props: {
	tone?: "default" | "ok" | "warn" | "danger" | "brand";
	children: ReactNode;
	title?: string;
}): ReactNode {
	const tone = props.tone ?? "default";
	const toneClass = tone === "ok"
		? " dps-badgeOn"
		: tone === "warn"
			? " dps-badgeWarn"
			: tone === "danger"
				? " dps-badgeDanger"
				: tone === "brand"
					? " dps-badgeBrand"
					: "";
	return <span className={`dps-badge${toneClass}`} title={props.title}>{props.children}</span>;
}

/** 工具栏：搜索、计数与页面级操作放在同一个亮色条里。 */
export function Toolbar(props: { children: ReactNode }): ReactNode {
	return <div className="dps-toolbar">{props.children}</div>;
}

/** 计数胶囊。 */
export function CountChip(props: { children: ReactNode; title?: string }): ReactNode {
	return <span className="dps-countChip" title={props.title}>{props.children}</span>;
}

/** 带放大镜与清除按钮的搜索框。 */
export function SearchField(props: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	label?: string;
	clearLabel?: string;
}): ReactNode {
	return (
		<div className="dps-searchField">
			<span className="dps-searchIcon"><Icon name="search" size={14} /></span>
			<input
				type="search"
				className="dps-searchInput"
				value={props.value}
				placeholder={props.placeholder}
				aria-label={props.label ?? props.placeholder}
				onChange={(event) => props.onChange(event.target.value)}
			/>
			{props.value === "" ? null : (
				<button
					type="button"
					className="dps-searchClear"
					aria-label={props.clearLabel ?? "clear"}
					title={props.clearLabel ?? "clear"}
					onClick={() => props.onChange("")}
				>
					<Icon name="close" size={11} />
				</button>
			)}
		</div>
	);
}

/** 轻量 toast 渲染：居中浮层，读屏会播报。 */
export function Toast(props: { message: string | undefined }): ReactNode {
	if (props.message === undefined) return null;
	return (
		<div className="dps-toast" role="status" aria-live="polite">
			<Icon name="check" size={14} />
			{props.message}
		</div>
	);
}

/**
 * 附加信息浮层：触发按钮固定在原位，展开内容以 fixed 浮层覆盖在页面上。
 *
 * 不用原生 `<details>` 的原因：它会把下方内容整体推开，会话抽屉 / 长列表里
 * 一次展开就造成明显跳动。浮层不改变文档流高度，点击外部、按 Esc、滚动或
 * 改变窗口尺寸时自动收起；面板自身超长时内部滚动。
 *
 * @param props.label - 触发按钮文案（同时作为浮层无障碍名）。
 * @param props.title - 浮层标题，缺省用 label。
 * @param props.wide - 需要展示表格等宽内容时放宽面板。
 * @param props.children - 浮层内容。
 */
export function Disclosure(props: {
	label: string;
	children: ReactNode;
	title?: string;
	wide?: boolean;
	icon?: IconName;
	/** 以徽章样式呈现触发按钮：用于「N 个工具」这类计数本身即展开入口。 */
	badge?: boolean;
}): ReactNode {
	const [open, setOpen] = useState(false);
	const [position, setPosition] = useState<{ left: number; top: number } | undefined>(undefined);
	const container = useRef<HTMLSpanElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);

	/**
	 * 按触发按钮的视口位置重算浮层坐标：下方放得下就向下，否则向上；左右夹在视口内。
	 *
	 * 滚动时只重新定位、不收起：点击底部按钮往往伴随一次自动滚动，
	 * 若把滚动当作收起信号，浮层会在打开瞬间被自己的定位滚动关掉。
	 */
	const place = useCallback((): void => {
		const trigger = button.current;
		const layer = panel.current;
		if (trigger === null || layer === null) return;
		const triggerRect = trigger.getBoundingClientRect();
		const layerRect = layer.getBoundingClientRect();
		const gap = 6;
		const margin = 8;
		// 触发按钮滚出视口后浮层失去锚点，直接收起。
		if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
			setOpen(false);
			return;
		}
		const below = window.innerHeight - triggerRect.bottom;
		const top = Math.min(
			Math.max(margin, below >= layerRect.height + gap + margin
				? triggerRect.bottom + gap
				: triggerRect.top - layerRect.height - gap),
			Math.max(margin, window.innerHeight - layerRect.height - margin),
		);
		const left = Math.min(
			Math.max(margin, triggerRect.left),
			Math.max(margin, window.innerWidth - layerRect.width - margin),
		);
		setPosition({ left, top });
	}, []);

	// 打开后按触发按钮的位置定位：下方放得下就向下，否则向上；左右夹在视口内。
	useLayoutEffect(() => {
		if (!open) {
			setPosition(undefined);
			return;
		}
		place();
	}, [open, place]);

	// 点击外部 / Esc / 任意滚动 / 改变窗口尺寸：收起浮层。
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: MouseEvent): void => {
			if (container.current !== null && !container.current.contains(event.target as Node)) setOpen(false);
		};
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setOpen(false);
		};
		const onScroll = (): void => place();
		const onResize = (): void => place();
		document.addEventListener("mousedown", onPointerDown);
		document.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("scroll", onScroll, true);
		window.addEventListener("resize", onResize);
		return () => {
			document.removeEventListener("mousedown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("scroll", onScroll, true);
			window.removeEventListener("resize", onResize);
		};
	}, [open, place]);

	return (
		<span className="dps-disclosure" ref={container}>
			<button
				ref={button}
				type="button"
				className={props.badge === true ? "dps-disclosureBtn dps-disclosureBtnBadge" : "dps-disclosureBtn"}
				aria-expanded={open}
				aria-haspopup="dialog"
				title={props.label}
				onClick={() => setOpen(!open)}
			>
				{props.icon === undefined ? null : <Icon name={props.icon} size={12} />}
				<span>{props.label}</span>
				<Icon name="chevron" size={11} className={open ? "dps-chevronOpen" : undefined} />
			</button>
			{open ? (
				<div
					ref={panel}
					className={props.wide === true ? "dps-disclosurePanel dps-disclosureWide" : "dps-disclosurePanel"}
					style={position === undefined ? { visibility: "hidden" } : position}
					role="dialog"
					aria-label={props.title ?? props.label}
				>
					<div className="dps-disclosureTitle">{props.title ?? props.label}</div>
					<div className="dps-disclosureBody">{props.children}</div>
				</div>
			) : null}
		</span>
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
			<Icon name="chevron" size={12} className={props.open ? "dps-chevronOpen" : undefined} />
			{label}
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
	return (
		<div className="dps-empty" role="status">
			<span className="dps-emptyIcon"><Icon name="refresh" size={18} className="dps-spin" /></span>
			<span className="dps-emptyTitle">{props.t("loading")}</span>
		</div>
	);
}

/** 错误提示。 */
export function ErrorNotice(props: { message: string }): ReactNode {
	return <div className="dps-error" role="alert">{props.message}</div>;
}

/** 空状态；`children` 放主行动按钮，避免空页面只能看到说明。 */
export function EmptyState(props: {
	title: string;
	hint?: string;
	icon?: IconName;
	children?: ReactNode;
}): ReactNode {
	return (
		<div className="dps-empty">
			<span className="dps-emptyIcon"><Icon name={props.icon ?? "sparkle"} size={19} /></span>
			<span className="dps-emptyTitle">{props.title}</span>
			{props.hint === undefined ? null : <span className="dps-emptyHint">{props.hint}</span>}
			{props.children === undefined ? null : <div className="dps-emptyActions">{props.children}</div>}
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
	/** 标题下的补充说明（来源、数量等）。 */
	subtitle?: string;
}): ReactNode {
	const { open, onClose } = props;
	const dialog = useRef<HTMLDialogElement>(null);

	// 用原生 <dialog> + showModal()：弹窗进入浏览器 top layer，不受宿主容器
	// 的 transform / overflow / z-index 影响（这些会把 fixed 定位限制在祖先内）。
	useEffect(() => {
		const element = dialog.current;
		if (!open || element === null) return;
		if (!element.open) {
			try {
				element.showModal();
			}
			catch {
				// 不支持 showModal 的旧环境退化为普通 open 属性。
				element.setAttribute("open", "");
			}
		}
		return () => {
			if (element.open) element.close();
		};
	}, [open]);

	if (!open) return null;
	const panelClass = props.className === undefined ? "dps-modal" : `dps-modal ${props.className}`;
	return (
		<dialog
			ref={dialog}
			className="dps-dialog"
			aria-label={props.title}
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onMouseDown={(event) => {
				// 点击 ::backdrop 时 target 是 dialog 本身（点面板内部是子元素）。
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className={panelClass} role="dialog" aria-modal="true" aria-label={props.title}>
				<div className="dps-modalHead">
					<div className="dps-modalTitleWrap">
						<h3 className="dps-modalTitle">{props.title}</h3>
						{props.subtitle === undefined ? null : <p className="dps-modalSub">{props.subtitle}</p>}
					</div>
					<button type="button" className="dps-closeIcon" aria-label={props.title} onClick={onClose}>
						<Icon name="close" size={14} />
					</button>
				</div>
				<div className="dps-modalBody">{props.children}</div>
				{props.footer === undefined ? null : <div className="dps-modalFooter">{props.footer}</div>}
			</div>
		</dialog>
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

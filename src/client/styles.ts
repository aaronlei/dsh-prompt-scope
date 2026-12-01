/**
 * 本插件的样式表与注入函数。
 *
 * 约束：不依赖构建期 CSS 管线，也不假设宿主主题 token 名一定存在——颜色一律写成
 * `var(--dsh-*, 回退值)`，缺失变量时仍可读。注入只发生在 `apply()` 调用的
 * {@link injectStyles} 内，模块体本身没有副作用（bundle 是 lazy-CJS，模块体可能在
 * 非渲染时机执行）。
 *
 * @module dsh-prompt-scope/client/styles
 */

/** 样式标签的稳定标识，用于幂等注入与卸载清理。 */
export const STYLE_TAG = "dsh-prompt-scope/styles";

/** 全部 UI 样式（类名前缀 `dps-`，避免与宿主样式冲突）。 */
export const CSS = `
.dps-root {
	--dps-text: var(--dsh-color-text, #1f2329);
	--dps-muted: var(--dsh-color-text-secondary, #6b7280);
	--dps-faint: var(--dsh-color-text-tertiary, #9aa0a6);
	--dps-bg: var(--dsh-color-bg, #ffffff);
	--dps-surface: var(--dsh-color-bg-elevated, #ffffff);
	--dps-surface-2: var(--dsh-color-bg-subtle, #f5f6f8);
	--dps-border: var(--dsh-color-border, #e3e6ea);
	--dps-primary: var(--dsh-color-primary, #4d6bfe);
	--dps-primary-text: var(--dsh-color-on-primary, #ffffff);
	--dps-danger: var(--dsh-color-danger, #d92d20);
	--dps-danger-soft: var(--dsh-color-danger-subtle, #fef3f2);
	--dps-ok: var(--dsh-color-success, #12b76a);
	--dps-radius: var(--dsh-radius-md, 8px);
	--dps-radius-lg: var(--dsh-radius-lg, 12px);
	--dps-shadow: var(--dsh-shadow-popover, 0 12px 32px rgba(15, 23, 42, 0.18));
	color: var(--dps-text);
	font-size: 14px;
	line-height: 1.55;
}
body[data-ds-dark-theme] .dps-root {
	--dps-text: var(--dsh-color-text, #e8eaed);
	--dps-muted: var(--dsh-color-text-secondary, #a8b0bb);
	--dps-faint: var(--dsh-color-text-tertiary, #8b939f);
	--dps-bg: var(--dsh-color-bg, #17181c);
	--dps-surface: var(--dsh-color-bg-elevated, #1f2127);
	--dps-surface-2: var(--dsh-color-bg-subtle, #262830);
	--dps-border: var(--dsh-color-border, #33363e);
	--dps-danger-soft: var(--dsh-color-danger-subtle, #3a1d1d);
}
.dps-root *, .dps-root *::before, .dps-root *::after { box-sizing: border-box; }

/* --- 设置页 --------------------------------------------------------------- */
.dps-settings {
	padding: 16px 16px 40px;
	min-width: 0; min-height: 0; height: 100%;
	box-sizing: border-box; overflow-y: auto;
}
.dps-pageHeader { margin-bottom: 16px; }

/* 管理界面概览条（插件卡片页顶部）。 */
.dps-overview {
	display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius); background: var(--dps-surface-2);
}
.dps-overviewStats { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
.dps-overviewMeta { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 12px; color: var(--dps-faint); }
.dps-management { display: flex; flex-direction: column; gap: 14px; }
.dps-pageTitle { margin: 0; font-size: 20px; font-weight: 600; color: var(--dps-text); }
.dps-pageSub { margin: 4px 0 0; color: var(--dps-muted); font-size: 13px; }
.dps-statusBar {
	margin: 12px 0 18px; padding: 10px 12px; border: 1px solid var(--dps-border);
	border-radius: var(--dps-radius); background: var(--dps-surface-2);
	display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; font-size: 12px; color: var(--dps-muted);
}
.dps-statusItem { display: inline-flex; gap: 6px; align-items: center; min-width: 0; }
.dps-statusValue { color: var(--dps-text); font-family: var(--dsh-font-family-mono, ui-monospace, monospace); word-break: break-all; }
.dps-badge {
	display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px;
	font-size: 12px; line-height: 18px; border: 1px solid var(--dps-border); color: var(--dps-muted);
}
.dps-badgeOn { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 40%, transparent); }
.dps-badgeOff { color: var(--dps-muted); }
.dps-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }

.dps-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--dps-border); margin-bottom: 0; }
.dps-tab {
	appearance: none; background: transparent; border: none; border-bottom: 2px solid transparent;
	color: var(--dps-muted); font: inherit; font-size: 14px; padding: 8px 12px; cursor: pointer; margin-bottom: -1px;
	white-space: nowrap;
}
.dps-tab:hover { color: var(--dps-text); }
.dps-tabActive { color: var(--dps-text); border-bottom-color: var(--dps-primary); font-weight: 500; }

/* --- 通用布局 ------------------------------------------------------------- */
.dps-stack { display: flex; flex-direction: column; gap: 14px; }
.dps-rowWrap { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.dps-grow { flex: 1 1 auto; min-width: 0; }
.dps-muted { color: var(--dps-muted); }
.dps-faint { color: var(--dps-faint); }
.dps-error { color: var(--dps-danger); white-space: pre-wrap; word-break: break-word; }
.dps-divider { height: 1px; background: var(--dps-border); margin: 12px 0; border: 0; }
.dps-empty {
	padding: 20px 12px; border: 1px dashed var(--dps-border); border-radius: var(--dps-radius);
	color: var(--dps-muted); text-align: center; font-size: 13px;
}
.dps-emptyHint { display: block; margin-top: 4px; font-size: 12px; color: var(--dps-faint); }

.dps-card { border: 1px solid var(--dps-border); border-radius: var(--dps-radius-lg); background: var(--dps-surface); }
/* 当前有技能的来源：主色（蓝）高亮边框，与 DSH 的选中态一致。 */
.dps-sourceCardActive {
	border-color: color-mix(in srgb, var(--dps-primary) 60%, var(--dps-border));
	box-shadow: 0 0 0 1px color-mix(in srgb, var(--dps-primary) 25%, transparent);
}
.dps-skillPath { font-size: 11px; word-break: break-all; }
.dps-cardHead {
	display: flex; gap: 10px; align-items: center; justify-content: space-between;
	padding: 12px 14px; border-bottom: 1px solid var(--dps-border);
}
.dps-cardTitle { margin: 0; font-size: 15px; font-weight: 600; }
.dps-cardActions { display: flex; flex-wrap: wrap; gap: 8px; }
.dps-cardBody { padding: 14px; }
.dps-subsection { margin-top: 14px; }
.dps-subTitle { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--dps-text); }
.dps-details { margin-top: 10px; }
.dps-summary { cursor: pointer; color: var(--dps-muted); font-size: 13px; user-select: none; }
.dps-summary:hover { color: var(--dps-text); }
.dps-detailsBody { padding: 10px 0 0; }

/* --- 按钮与表单 ----------------------------------------------------------- */
.dps-btn {
	appearance: none; border: 1px solid var(--dps-border); background: var(--dps-surface);
	color: var(--dps-text); font: inherit; font-size: 13px; line-height: 20px; padding: 5px 12px;
	border-radius: var(--dps-radius); cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
}
.dps-btn:hover:not(:disabled) { border-color: var(--dps-primary); color: var(--dps-primary); }
.dps-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.dps-btnPrimary { background: var(--dps-primary); border-color: var(--dps-primary); color: var(--dps-primary-text); }
.dps-btnPrimary:hover:not(:disabled) { color: var(--dps-primary-text); filter: brightness(1.06); }
.dps-btnDanger { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 45%, var(--dps-border)); }
.dps-btnDanger:hover:not(:disabled) { color: var(--dps-danger); border-color: var(--dps-danger); background: var(--dps-danger-soft); }
.dps-btnGhost { border-color: transparent; background: transparent; color: var(--dps-muted); }
.dps-btnSmall { padding: 2px 8px; font-size: 12px; line-height: 18px; }
.dps-btnTiny { padding: 1px 6px; font-size: 12px; line-height: 18px; border-color: transparent; background: transparent; color: var(--dps-muted); }
.dps-btnTiny:hover:not(:disabled) { border-color: var(--dps-border); }

.dps-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dps-fieldRow { display: flex; flex-wrap: wrap; gap: 14px; }
.dps-fieldRow > .dps-field { flex: 1 1 220px; }
.dps-label { font-size: 13px; font-weight: 500; color: var(--dps-text); }
.dps-hint { font-size: 12px; color: var(--dps-faint); }
.dps-input, .dps-textarea, .dps-select {
	width: 100%; font: inherit; font-size: 13px; color: var(--dps-text); background: var(--dps-bg);
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius); padding: 6px 9px; outline: none;
}
.dps-input:focus, .dps-textarea:focus, .dps-select:focus { border-color: var(--dps-primary); }
.dps-textarea { min-height: 88px; resize: vertical; }
.dps-input::placeholder, .dps-textarea::placeholder { color: var(--dps-faint); }
.dps-search { max-width: 300px; }
.dps-check { display: inline-flex; gap: 7px; align-items: center; font-size: 13px; cursor: pointer; min-width: 0; }
.dps-check input { accent-color: var(--dps-primary); margin: 0; flex: none; }
.dps-checkName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-inline { display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; }

/* --- 列表 ----------------------------------------------------------------- */
.dps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.dps-listItem {
	display: flex; gap: 12px; align-items: flex-start; justify-content: space-between;
	padding: 10px 0; border-bottom: 1px solid var(--dps-border);
}
.dps-listItem:last-child { border-bottom: none; }
.dps-listMain { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
.dps-listName { font-size: 14px; font-weight: 500; color: var(--dps-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-listMeta { font-size: 12px; color: var(--dps-faint); display: flex; flex-wrap: wrap; gap: 4px 12px; }
.dps-listDesc { font-size: 13px; color: var(--dps-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-listActions { display: flex; flex-wrap: wrap; gap: 6px; flex: none; align-items: center; }
.dps-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.dps-tag {
	font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 4px;
	background: var(--dps-surface-2); color: var(--dps-muted); border: 1px solid var(--dps-border);
}
.dps-checkGrid { display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow: auto; padding: 8px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius); background: var(--dps-surface-2); }
.dps-checkGrid .dps-check { padding: 2px 0; }

/* 技能分组（按来源）：组头是整组全选/取消，配置页在组头下方展示来源说明。 */
.dps-skillGroups {
	display: flex; flex-direction: column; gap: 10px; max-height: 320px; overflow: auto;
	padding: 8px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius); background: var(--dps-surface-2);
}
.dps-skillGroup { display: flex; flex-direction: column; gap: 4px; }
.dps-skillGroupHead { display: flex; flex-direction: column; gap: 2px; padding-bottom: 4px; border-bottom: 1px dashed var(--dps-border); }
.dps-skillGroupTitle { display: inline-flex; gap: 6px; align-items: baseline; font-weight: 600; }
.dps-skillGroupHint { margin-left: 21px; font-size: 12px; color: var(--dps-faint); line-height: 1.45; }
.dps-skillGroupBody { display: flex; flex-direction: column; gap: 4px; padding: 2px 0 2px 21px; }
.dps-skillGroupBody .dps-check { padding: 1px 0; }

/* --- 作用域列表 ----------------------------------------------------------- */
.dps-scopeTabs {
	display: flex; flex-wrap: wrap; gap: 4px;
	border-bottom: 1px solid var(--dps-border);
}
.dps-scopeTab {
	appearance: none; background: transparent; border: none; border-bottom: 2px solid transparent;
	color: var(--dps-muted); font: inherit; font-size: 13px; padding: 7px 12px; margin-bottom: -1px;
	cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
}
.dps-scopeTab:hover { color: var(--dps-text); }
.dps-scopeTabActive { color: var(--dps-text); border-bottom-color: var(--dps-primary); font-weight: 600; }
.dps-scopeTabCount {
	padding: 0 6px; border: 1px solid var(--dps-border); border-radius: 999px;
	background: var(--dps-surface-2); color: var(--dps-faint); font-size: 11px; line-height: 16px;
}
.dps-scopeTabActive .dps-scopeTabCount {
	color: var(--dps-primary); border-color: color-mix(in srgb, var(--dps-primary) 40%, var(--dps-border));
}
/* 孤儿计数是告警色，选中页签的主色规则不得覆盖它（两者同特异性，靠后生效）。 */
.dps-scopeTabCountOrphan,
.dps-scopeTabActive .dps-scopeTabCountOrphan {
	color: var(--dps-danger);
	border-color: color-mix(in srgb, var(--dps-danger) 40%, var(--dps-border));
	background: transparent;
}
/* 全局层只有一个：缺省时用居中的「+」创建，已存在时在行上提供编辑与清除。 */
.dps-globalCreate {
	display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
	width: 100%; padding: 44px 20px;
	border: 1px dashed color-mix(in srgb, var(--dps-primary) 30%, var(--dps-border));
	border-radius: var(--dps-radius-lg);
	background: linear-gradient(180deg, color-mix(in srgb, var(--dps-primary) 5%, var(--dps-surface)), var(--dps-surface));
	color: var(--dps-text); font: inherit; text-align: center; cursor: pointer;
	transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dps-globalCreate:hover:not(:disabled) {
	border-color: var(--dps-primary);
	box-shadow: 0 8px 24px color-mix(in srgb, var(--dps-primary) 14%, transparent);
}
.dps-globalCreate:disabled { cursor: not-allowed; opacity: 0.55; }
.dps-globalCreatePlus {
	display: inline-flex; align-items: center; justify-content: center;
	width: 46px; height: 46px; border-radius: 999px;
	color: var(--dps-primary);
	background: color-mix(in srgb, var(--dps-primary) 12%, transparent);
	border: 1px solid color-mix(in srgb, var(--dps-primary) 28%, transparent);
	transition: transform 140ms ease, background-color 140ms ease;
}
.dps-globalCreate:hover:not(:disabled) .dps-globalCreatePlus {
	transform: scale(1.08);
	background: color-mix(in srgb, var(--dps-primary) 20%, transparent);
}
.dps-globalCreateTitle { font-size: 14px; font-weight: 600; color: var(--dps-text); }
.dps-globalCreateHint { max-width: 46ch; font-size: 12px; line-height: 1.5; color: var(--dps-faint); }
.dps-scopeRows { display: flex; flex-direction: column; gap: 6px; }
.dps-scopeRow {
	display: flex; flex-direction: column; gap: 3px;
	padding: 8px 12px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface);
	transition: background-color 120ms ease, border-color 120ms ease;
}
.dps-scopeRow:hover {
	background: var(--dsw-alias-interactive-bg-hover, var(--dps-surface-2));
	border-color: color-mix(in srgb, var(--dps-primary) 35%, var(--dps-border));
}
.dps-scopeRowLive { border-style: dashed; }
.dps-scopeRowOrphan { border-style: dashed; background: var(--dps-surface-2); }
.dps-orphanGroup { margin-top: 14px; }
.dps-scopeRowLine { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
.dps-scopeRowTitleLine { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.dps-scopeRowTitle {
	font-size: 13px; font-weight: 600; color: var(--dps-text);
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dps-scopeTitleLink {
	appearance: none; border: none; background: transparent; padding: 0;
	color: var(--dps-primary); font: inherit; font-size: 13px; font-weight: 600;
	cursor: pointer; display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%;
}
.dps-scopeTitleLink:hover { text-decoration: underline; }
.dps-scopeBadge {
	display: inline-flex; align-items: center; padding: 0 6px; border-radius: 999px;
	border: 1px solid var(--dps-border); font-size: 11px; line-height: 16px; color: var(--dps-muted);
}
.dps-scopeBadgeLive { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 40%, transparent); }
.dps-scopeBadgeWarn { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 40%, transparent); }
.dps-scopeRowMeta {
	display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
	font-size: 11px; color: var(--dps-faint); min-width: 0;
}
.dps-scopePlan {
	padding: 0 6px; border-radius: 6px; border: 1px solid var(--dps-border);
	background: var(--dps-surface-2); font-size: 11px; line-height: 17px; color: var(--dps-text);
	max-width: 100%; overflow-wrap: anywhere;
}
.dps-scopePlanNone { color: var(--dps-faint); }
.dps-scopeTime { font-size: 11px; color: var(--dps-faint); }
.dps-scopeRowActions { display: flex; flex-wrap: nowrap; gap: 4px; flex: none; }

.dps-scopePager {
	display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px;
	padding-top: 4px;
}
.dps-scopePagerBtn {
	min-width: 26px; height: 26px; padding: 0 6px; border: 1px solid var(--dps-border);
	border-radius: 6px; background: var(--dps-surface); color: var(--dps-text);
	font: inherit; font-size: 12px; line-height: 20px; cursor: pointer;
}
.dps-scopePagerBtn:hover:not(:disabled) { border-color: var(--dps-primary); color: var(--dps-primary); }
.dps-scopePagerBtnOn {
	border-color: var(--dps-primary); background: var(--dps-primary); color: var(--dps-primary-text);
}
.dps-scopePagerBtn:disabled { opacity: 0.45; cursor: not-allowed; }
.dps-scopePagerGap { padding: 0 2px; color: var(--dps-faint); }
.dps-scopePagerSize, .dps-scopePagerJump {
	display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--dps-muted);
}
.dps-scopePageSize { width: auto; padding: 3px 6px; font-size: 12px; }
.dps-scopeJumpInput { width: 56px; padding: 3px 6px; font-size: 12px; text-align: center; }

/* --- 表格 ----------------------------------------------------------------- */
.dps-tableWrap { overflow: auto; border: 1px solid var(--dps-border); border-radius: var(--dps-radius); }
.dps-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.dps-table th, .dps-table td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--dps-border); vertical-align: top; }
.dps-table th { background: var(--dps-surface-2); color: var(--dps-muted); font-weight: 500; font-size: 12px; white-space: nowrap; }
.dps-table tr:last-child td { border-bottom: none; }
.dps-mono { font-family: var(--dsh-font-family-mono, ui-monospace, monospace); font-size: 12px; }

/* --- 模态与浮层 ----------------------------------------------------------- */
.dps-modalBackdrop, .dps-panelBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(15, 23, 42, 0.32);
	display: flex; align-items: center; justify-content: center; padding: 20px;
}
.dps-modalBackdrop { overflow: auto; }
.dps-modal {
	width: min(680px, 100%); max-height: calc(100vh - 40px); display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text); border-radius: var(--dps-radius-lg);
	box-shadow: var(--dps-shadow); border: 1px solid var(--dps-border);
}
/* 两个预览（提示词 / 指令）共用同一宽度：比默认弹窗宽一档，又不至于压到右侧抽屉。 */
.dps-modalPreview { width: min(800px, 100%); }
.dps-modalHead { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--dps-border); }
.dps-modalTitle { margin: 0; font-size: 15px; font-weight: 600; }
.dps-modalBody { padding: 16px; overflow: auto; min-height: 40px; }
.dps-modalFooter { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dps-border); }
.dps-closeIcon {
	appearance: none; border: none; background: transparent; color: var(--dps-muted); cursor: pointer;
	font-size: 18px; line-height: 1; padding: 4px 6px; border-radius: var(--dps-radius);
}
.dps-closeIcon:hover { color: var(--dps-text); background: var(--dps-surface-2); }

/* 会话抽屉：挂在 shell.overlay（root frame-wide floating layer），fixed 相对视口。 */
.dps-drawerBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(15, 23, 42, 0.28);
	display: flex; justify-content: flex-end; pointer-events: auto;
}
.dps-drawer {
	width: min(480px, 100vw); height: 100%; display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text);
	box-shadow: -12px 0 32px rgba(15, 23, 42, 0.18); border-left: 1px solid var(--dps-border);
}
.dps-drawerHead { display: flex; align-items: center; gap: 10px; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--dps-border); }
.dps-drawerTitle { margin: 0; font-size: 15px; font-weight: 600; }
.dps-drawerBody { flex: 1 1 auto; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 16px; }
.dps-panelSection { display: flex; flex-direction: column; gap: 8px; }
.dps-panelSectionTitle { margin: 0; font-size: 13px; font-weight: 600; color: var(--dps-text); display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.dps-drawerFooter { display: flex; flex-direction: column; gap: 6px; padding: 12px 16px; border-top: 1px solid var(--dps-border); }
.dps-saveBar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-start; }
.dps-saveHint { font-size: 12px; color: var(--dps-faint); text-align: left; }
.dps-saveDirty {
	font-size: 12px; color: var(--dps-danger); border: 1px solid color-mix(in srgb, var(--dps-danger) 40%, transparent);
	background: var(--dps-danger-soft); border-radius: var(--dps-radius); padding: 4px 8px;
}
.dps-notice {
	padding: 8px 10px; border-radius: var(--dps-radius); font-size: 12px;
	background: var(--dps-surface-2); color: var(--dps-muted); border: 1px solid var(--dps-border);
}
.dps-noticeWarn { color: var(--dps-danger); background: var(--dps-danger-soft); border-color: color-mix(in srgb, var(--dps-danger) 35%, transparent); }
.dps-tabIntro { margin: 0; }

.dps-toast {
	position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 1300;
	max-width: min(560px, calc(100vw - 32px)); padding: 9px 14px; border-radius: var(--dps-radius);
	background: var(--dps-text); color: var(--dps-bg); font-size: 13px; box-shadow: var(--dps-shadow);
}

/* --- 会话输入框按钮 ------------------------------------------------------- */
/* 该按钮渲染在 composer 工具行（无 .dps-root 祖先），因此变量都带字面量回退。 */
.dps-trigger {
	appearance: none; border: none; background: transparent; color: var(--dps-muted, #6b7280); cursor: pointer;
	display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: var(--dps-radius, 8px);
	font: inherit; font-size: 13px; line-height: 20px; flex: none; max-width: 180px;
}
.dps-trigger:hover { color: var(--dps-text, currentColor); background: var(--dps-surface-2, rgba(127, 127, 127, 0.12)); }
.dps-triggerLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-triggerDot { width: 6px; height: 6px; border-radius: 50%; background: var(--dps-primary, #4d6bfe); flex: none; }

/* --- 预览 ----------------------------------------------------------------- */
.dps-previewMeta { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 12px; color: var(--dps-muted); margin-bottom: 10px; }
/* 小标题右挂操作（如「全部展开」），标题与按钮同一行对齐。 */
.dps-subTitleRow { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.dps-subTitleRow > .dps-subTitle { margin: 0; }
.dps-sectionList { display: flex; flex-direction: column; gap: 8px; }
.dps-sectionRow { border: 1px solid var(--dps-border); border-radius: var(--dps-radius); padding: 8px 10px; background: var(--dps-surface); }
.dps-sectionRowOff { opacity: 0.6; }
.dps-sectionHead { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; font-size: 13px; }
/* 行尾的展开/收起按钮：贴右，与左侧标签、统计同一行。 */
.dps-sectionHead > .dps-btn { margin-left: auto; }
.dps-sectionName { font-weight: 500; overflow-wrap: anywhere; }
.dps-sectionMeta { font-size: 12px; color: var(--dps-faint); display: flex; flex-wrap: wrap; gap: 4px 12px; }
.dps-sectionText {
	margin: 6px 0 0; max-height: 400px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dsh-font-family-mono, ui-monospace, monospace); font-size: 12px; line-height: 1.5;
	background: var(--dps-surface-2); border-radius: var(--dps-radius); padding: 8px;
}
.dps-code {
	margin: 0; max-height: 46vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dsh-font-family-mono, ui-monospace, monospace); font-size: 12px; line-height: 1.55;
	background: var(--dps-surface-2); border: 1px solid var(--dps-border); border-radius: var(--dps-radius); padding: 10px;
}

/* --- 三段定制位编辑器 ----------------------------------------------------- */
.dps-placement { display: flex; flex-direction: column; gap: 12px; }
.dps-placementIntro { margin: 0 0 2px; line-height: 1.5; }
.dps-slotCard {
	display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius); background: var(--dps-surface);
	transition: border-color 0.15s ease, opacity 0.15s ease;
}
.dps-slotCardMuted { opacity: 0.72; }
.dps-slotHead { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dps-slotTitle { font-size: 14px; font-weight: 600; color: var(--dps-text); }
.dps-slotBadge {
	font-family: var(--dsh-font-family-mono, ui-monospace, monospace); font-size: 11px;
	padding: 1px 7px; border-radius: 999px; color: var(--dps-muted);
	background: var(--dps-surface-2); border: 1px solid var(--dps-border); white-space: nowrap;
}
.dps-slotHint { margin: 0; font-size: 12px; color: var(--dps-faint); line-height: 1.5; }
/* 三态分段控件：一眼可见当前选择，操作只需一次点击。 */
.dps-seg { display: inline-flex; flex-wrap: wrap; gap: 0; border: 1px solid var(--dps-border); border-radius: var(--dps-radius); overflow: hidden; align-self: flex-start; }
.dps-segBtn {
	appearance: none; border: none; border-right: 1px solid var(--dps-border); background: var(--dps-surface-2);
	color: var(--dps-muted); font: inherit; font-size: 13px; padding: 5px 12px; cursor: pointer;
}
.dps-segBtn:last-child { border-right: none; }
.dps-segBtn:hover:not(:disabled) { color: var(--dps-text); }
.dps-segBtnOn { background: var(--dps-primary); color: var(--dps-primary-text); }
.dps-segBtnOn:hover:not(:disabled) { color: var(--dps-primary-text); filter: brightness(1.06); }
.dps-segBtn:disabled { opacity: 0.55; cursor: not-allowed; }

@media (max-width: 640px) {
	.dps-settings { padding: 12px 12px 24px; }
	.dps-tabs { gap: 2px; }
	.dps-tab { padding: 8px 10px; font-size: 13px; }
	.dps-fieldRow > .dps-field { flex-basis: 100%; }
	.dps-listItem { flex-direction: column; }
	.dps-listActions { align-self: flex-end; }
	.dps-scopeRowLine { align-items: flex-start; }
	.dps-scopeRowActions { flex-wrap: wrap; justify-content: flex-end; }
	.dps-scopePlan { max-width: 100%; }
	.dps-scopePager { justify-content: flex-start; }
	.dps-drawer { width: 100vw; }
}
`;

/** 提取 Node 环境下的 `document`；SSR/非浏览器环境返回 `undefined`。 */
function activeDocument(): Document | undefined {
	return typeof document === "undefined" ? undefined : document;
}

/**
 * 幂等注入样式表；重复调用不会重复插入。
 *
 * @returns 移除本次注入的 disposer；样式标签已存在或非浏览器环境时返回 `undefined`。
 */
export function injectStyles(): (() => void) | undefined {
	const doc = activeDocument();
	if (doc === undefined) return undefined;
	const selector = `style[data-plugin-css="${STYLE_TAG}"]`;
	if (doc.querySelector(selector) !== null) return undefined;
	const style = doc.createElement("style");
	style.dataset.plugin = "dsh-prompt-scope";
	style.dataset.pluginCss = STYLE_TAG;
	style.textContent = CSS;
	doc.head.appendChild(style);
	return () => {
		if (style.parentNode !== null) style.parentNode.removeChild(style);
	};
}

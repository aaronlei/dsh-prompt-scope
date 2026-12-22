/**
 * 本插件的样式表与注入函数。
 *
 * 视觉约束：
 *   - 颜色一律经 `var(--dsw-*, 回退值)` 读取 DSH 主题 token（当前宿主是 `--dsw-alias-*` 语义层），
 *     宿主缺失变量时用自带的浅色回退值，保证独立可读；
 *   - 品牌色是插件自己的蓝紫锚点，不依赖宿主的 `--dsw-alias-brand-*`（那套在 DSH 是中性黑白）；
 *   - 深浅主题都通过颜色变量切换，不在组件里判断主题。
 *
 * 结构约定：管理页是「侧栏导航 + 主区」两栏，窄屏折叠成顶部横条。
 * 类名前缀统一 `dps-`，避免与宿主样式冲突。
 *
 * 注入只发生在 `apply()` 调用的 {@link injectStyles} 内，模块体本身没有副作用
 * （bundle 是 lazy-CJS，模块体可能在非渲染时机执行）。
 *
 * @module dsh-prompt-scope/client/styles
 */

/** 样式标签的稳定标识，用于幂等注入与卸载清理。 */
export const STYLE_TAG = "dsh-prompt-scope/styles";

/** 全部 UI 样式（类名前缀 `dps-`）。 */
export const CSS = `
/* ============================================================================
 * 1. 设计变量
 * ========================================================================== */
.dps-root {
	/* 文字：主色尽量深，只用两级次要色，第三级只给真正的注释。 */
	--dps-text: var(--dsw-alias-label-primary, #16181d);
	--dps-text-2: var(--dsw-alias-label-secondary, #4d5563);
	--dps-text-3: var(--dsw-alias-label-tertiary, #6b7382);
	--dps-text-disabled: var(--dsw-alias-label-dimmed, #a7aeb9);

	/* 表面：page 是画布，surface 是卡片，subtle 是卡片内嵌区。 */
	--dps-page: var(--dsw-alias-bg-base, #ffffff);
	--dps-surface: var(--dsw-alias-bg-layer-2, #ffffff);
	--dps-surface-2: var(--dsw-alias-bg-layer-1, #f7f8fb);
	--dps-surface-3: var(--dsw-alias-bg-layer-3, #f1f3f8);
	--dps-canvas: color-mix(in srgb, #4d6bfe 2.2%, var(--dps-page));

	--dps-border: var(--dsw-alias-border-l2, #e4e8ef);
	--dps-border-strong: var(--dsw-alias-border-l3, #d3d9e4);
	--dps-border-subtle: var(--dsw-alias-border-l1, #eef1f6);

	/* 品牌：插件的识别色，按钮/选中/图标都用它。 */
	--dps-brand: #4d6bfe;
	--dps-brand-strong: #3a55e8;
	--dps-brand-2: #7c5cff;
	--dps-brand-ink: #ffffff;
	--dps-brand-soft: color-mix(in srgb, var(--dps-brand) 10%, transparent);
	--dps-brand-soft-2: color-mix(in srgb, var(--dps-brand) 18%, transparent);
	--dps-brand-line: color-mix(in srgb, var(--dps-brand) 42%, var(--dps-border));
	--dps-brand-grad: linear-gradient(135deg, #5b78ff 0%, #4d6bfe 52%, #6a5cff 100%);

	/* 语义色：成功 / 提醒 / 危险，背景是低饱和的浅色块。 */
	--dps-ok: var(--dsw-alias-state-success-primary, #0f9f6e);
	--dps-ok-soft: color-mix(in srgb, var(--dps-ok) 11%, transparent);
	--dps-warn: var(--dsw-alias-state-warn-primary, #b45309);
	--dps-warn-soft: color-mix(in srgb, var(--dps-warn) 13%, transparent);
	--dps-danger: var(--dsw-alias-state-error-primary, #d92d20);
	--dps-danger-soft: color-mix(in srgb, var(--dps-danger) 9%, transparent);
	--dps-info: #0b7bd4;
	--dps-info-soft: color-mix(in srgb, var(--dps-info) 10%, transparent);

	/* 尺寸与阴影。 */
	--dps-radius-xs: var(--dsw-radius-xs, 6px);
	--dps-radius-sm: var(--dsw-radius-sm, 8px);
	--dps-radius: var(--dsw-radius-md, 12px);
	--dps-radius-lg: var(--dsw-radius-lg, 16px);
	--dps-shadow-card: 0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.03);
	--dps-shadow-hover: 0 2px 4px rgba(16, 24, 40, 0.05), 0 10px 24px -12px rgba(16, 24, 40, 0.16);
	--dps-shadow-pop: var(--dsw-elevation-panel, 0 18px 48px rgba(16, 24, 40, 0.18));
	--dps-ring: 0 0 0 3px color-mix(in srgb, var(--dps-brand) 22%, transparent);

	/*
	 * 玻璃选中态：中间深、边缘浅的水晶质感——径向深蓝为底，浮一层底部绿光
	 * （只一点点），再用内侧白光带与顶部高光做出边缘透亮的玻璃感。
	 * 填充 / 文字 / 描边 / 外发光都拆成变量，调色不牵动品牌主按钮。
	 */
	--dps-glass-fill:
		radial-gradient(120% 130% at 50% 118%, rgba(96, 226, 196, 0.6) 0%, rgba(96, 226, 196, 0) 50%),
		radial-gradient(92% 92% at 50% 42%, #3a72d0 0%, #5a8ce4 42%, #98c1f2 74%, #e8f4ff 100%);
	--dps-glass-ink: #ffffff;
	--dps-glass-ink-shadow: 0 1px 2px rgba(12, 36, 92, 0.55);
	--dps-glass-border: rgba(222, 246, 255, 0.95);
	--dps-glass-glow: rgba(40, 90, 210, 0.42);
	--dps-glass-sheen:
		radial-gradient(105% 125% at 50% 48%, rgba(255, 255, 255, 0) 44%, rgba(168, 255, 222, 0.78) 94%, rgba(168, 255, 222, 0.9) 100%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.7) 0%, rgba(255, 255, 255, 0.06) 42%, rgba(255, 255, 255, 0) 58%);
	--dps-glass-shadow:
		inset 0 1px 1px rgba(255, 255, 255, 1),
		inset 0 0 0 1px rgba(255, 255, 255, 0.34),
		inset 0 -2px 10px rgba(206, 255, 244, 0.58),
		0 3px 10px var(--dps-glass-glow);
	--dps-glass-chip-bg: rgba(255, 255, 255, 0.92);
	--dps-glass-chip-ink: #1f4aa8;

	/* 旧的别名保留给历史类名使用。 */
	--dps-muted: var(--dps-text-2);
	--dps-faint: var(--dps-text-3);
	--dps-bg: var(--dps-surface);
	--dps-primary: var(--dps-brand);
	--dps-primary-text: var(--dps-brand-ink);
	--dps-sidebar-width: 272px;
	--dps-font-mono: var(--dsw-font-family-mono, var(--dsh-font-family-mono, ui-monospace, "SF Mono", Consolas, monospace));

	color: var(--dps-text);
	font-size: 14px;
	line-height: 1.55;
	-webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .dps-root {
	--dps-text: var(--dsw-alias-label-primary, #eef0f4);
	--dps-text-2: var(--dsw-alias-label-secondary, #b3bac6);
	--dps-text-3: var(--dsw-alias-label-tertiary, #8c95a3);
	--dps-text-disabled: var(--dsw-alias-label-dimmed, #5c6472);
	--dps-page: var(--dsw-alias-bg-base, #151517);
	--dps-surface: var(--dsw-alias-bg-layer-2, #26272b);
	--dps-surface-2: var(--dsw-alias-bg-layer-1, #1e1f22);
	--dps-surface-3: var(--dsw-alias-bg-layer-3, #2e2f34);
	--dps-canvas: color-mix(in srgb, #4d6bfe 4.5%, var(--dps-page));
	--dps-border: var(--dsw-alias-border-l2, #3a3c42);
	--dps-border-strong: var(--dsw-alias-border-l3, #4a4c54);
	--dps-border-subtle: var(--dsw-alias-border-l1, #2b2d32);
	--dps-brand: #7c93ff;
	--dps-brand-strong: #6a80f5;
	--dps-brand-2: #a78bfa;
	--dps-brand-ink: #0e1220;
	--dps-brand-soft: color-mix(in srgb, var(--dps-brand) 16%, transparent);
	--dps-brand-soft-2: color-mix(in srgb, var(--dps-brand) 26%, transparent);
	--dps-brand-line: color-mix(in srgb, var(--dps-brand) 55%, var(--dps-border));
	--dps-brand-grad: linear-gradient(135deg, #8aa0ff 0%, #7c93ff 55%, #a78bfa 100%);
	--dps-ok: var(--dsw-alias-state-success-primary, #34d399);
	--dps-warn: var(--dsw-alias-state-warn-primary, #fbbf24);
	--dps-danger: var(--dsw-alias-state-error-primary, #f87171);
	--dps-info: #60a5fa;
	--dps-shadow-card: 0 1px 2px rgba(0, 0, 0, 0.22);
	--dps-shadow-hover: 0 2px 6px rgba(0, 0, 0, 0.28), 0 12px 28px -14px rgba(0, 0, 0, 0.5);
	--dps-glass-fill:
		radial-gradient(120% 120% at 50% 112%, rgba(96, 226, 196, 0.48) 0%, rgba(96, 226, 196, 0) 44%),
		radial-gradient(92% 92% at 50% 42%, #153a86 0%, #2b56b4 44%, #6c98d6 76%, #d3e8ff 100%);
	--dps-glass-ink: #ffffff;
	--dps-glass-ink-shadow: 0 1px 2px rgba(3, 10, 30, 0.65);
	--dps-glass-border: rgba(178, 215, 255, 0.88);
	--dps-glass-glow: rgba(20, 60, 150, 0.55);
	--dps-glass-sheen:
		radial-gradient(105% 125% at 50% 48%, rgba(255, 255, 255, 0) 44%, rgba(150, 255, 210, 0.68) 94%, rgba(150, 255, 210, 0.84) 100%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.05) 42%, rgba(255, 255, 255, 0) 58%);
	--dps-glass-shadow:
		inset 0 1px 1px rgba(255, 255, 255, 0.9),
		inset 0 0 0 1px rgba(255, 255, 255, 0.26),
		inset 0 -2px 10px rgba(196, 250, 240, 0.42),
		0 3px 10px var(--dps-glass-glow);
	--dps-glass-chip-bg: rgba(255, 255, 255, 0.9);
	--dps-glass-chip-ink: #1f4aa8;
}
body[data-ds-dark-theme] .dps-root { color-scheme: dark; }
.dps-root *, .dps-root *::before, .dps-root *::after { box-sizing: border-box; }
.dps-ico { display: inline-block; vertical-align: middle; flex: none; }
.dps-spin { animation: dps-spin 1s linear infinite; }
@keyframes dps-spin { to { transform: rotate(360deg); } }
.dps-chevronOpen { transform: rotate(180deg); }
.dps-chevronForward { transform: rotate(-90deg); }
.dps-root :is(button, a, input, select, textarea, summary):focus-visible {
	outline: 2px solid var(--dps-brand);
	outline-offset: 2px;
	border-radius: var(--dps-radius-xs);
}

/* ============================================================================
 * 2. 管理壳：侧栏 + 主区
 * ========================================================================== */
.dps-management {
	display: grid;
	grid-template-columns: var(--dps-sidebar-width) minmax(0, 1fr);
	height: 100%;
	min-height: 0;
	background: var(--dps-canvas);
	color: var(--dps-text);
}
.dps-sidebar {
	display: flex;
	flex-direction: column;
	gap: 18px;
	min-height: 0;
	overflow-y: auto;
	padding: 22px 16px 18px;
	border-right: 1px solid var(--dps-border);
	background:
		linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 5%, transparent), transparent 220px),
		var(--dps-surface-2);
	scrollbar-width: thin;
}
.dps-brand { display: flex; gap: 11px; align-items: flex-start; padding: 0 4px; }
.dps-brandMark {
	display: inline-flex; align-items: center; justify-content: center;
	flex: none; width: 38px; height: 38px; border-radius: 12px;
	background: var(--dps-surface);
	border: 1px solid var(--dps-border);
	box-shadow: 0 6px 16px -10px color-mix(in srgb, var(--dps-brand) 45%, transparent);
}
.dps-brandText { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dps-brandTitle {
	margin: 0; font-size: 15px; font-weight: 650; line-height: 1.3; letter-spacing: 0.01em;
	color: var(--dps-text); text-wrap: balance;
}
.dps-brandSub { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dps-text-3); }

.dps-nav { display: flex; flex-direction: column; gap: 18px; }
.dps-navGroup { display: flex; flex-direction: column; gap: 3px; }
.dps-navGroupTitle {
	padding: 0 10px 5px; font-size: 11px; font-weight: 600; letter-spacing: 0.09em;
	text-transform: uppercase; color: var(--dps-text-3);
}
.dps-navItem {
	position: relative;
	display: flex; align-items: center; gap: 10px; width: 100%;
	appearance: none; border: 1px solid transparent; background: transparent;
	padding: 8px 10px; border-radius: var(--dps-radius-sm);
	color: var(--dps-text-2); font: inherit; font-size: 13.5px; font-weight: 500;
	text-align: left; cursor: pointer; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dps-navItem:hover { background: color-mix(in srgb, var(--dps-text) 5%, transparent); color: var(--dps-text); }
.dps-navItemActive {
	background: var(--dps-surface);
	border-color: var(--dps-border);
	color: var(--dps-text);
	font-weight: 600;
	box-shadow: var(--dps-shadow-card);
}
.dps-navItemActive::before {
	content: ""; position: absolute; left: -1px; top: 8px; bottom: 8px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-brand-grad);
}
.dps-navItemActive .dps-navIcon { color: var(--dps-brand); }
.dps-navIcon { display: inline-flex; flex: none; color: var(--dps-text-3); transition: color 140ms ease; }
.dps-navItem:hover .dps-navIcon { color: var(--dps-text-2); }
.dps-navLabel { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-navBadge {
	flex: none; min-width: 20px; padding: 0 6px; border-radius: 999px;
	background: var(--dps-surface-3); color: var(--dps-text-3);
	font-size: 11px; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums;
}
.dps-navBadgeWarn { background: var(--dps-danger-soft); color: var(--dps-danger); }

.dps-sidebarFoot {
	margin-top: auto; display: flex; flex-direction: column; gap: 10px;
	padding-top: 14px; border-top: 1px solid var(--dps-border);
}
.dps-metricGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.dps-metricMini {
	appearance: none; border: 1px solid var(--dps-border); background: var(--dps-surface);
	border-radius: var(--dps-radius-sm); padding: 7px 8px;
	display: flex; flex-direction: column; gap: 1px; text-align: left; font: inherit;
	color: var(--dps-text); cursor: default;
}
button.dps-metricMini { cursor: pointer; transition: border-color 140ms ease, box-shadow 140ms ease; }
button.dps-metricMini:hover { border-color: var(--dps-brand-line); box-shadow: var(--dps-shadow-card); }
.dps-metricMiniValue { font-size: 16px; font-weight: 650; line-height: 1.25; font-variant-numeric: tabular-nums; }
.dps-metricMiniLabel { font-size: 11px; color: var(--dps-text-3); line-height: 1.3; }
.dps-metricMiniWarn .dps-metricMiniValue { color: var(--dps-danger); }

.dps-dataDir {
	display: flex; align-items: center; gap: 6px; min-width: 0;
	padding: 6px 8px; border-radius: var(--dps-radius-xs);
	background: color-mix(in srgb, var(--dps-text) 4%, transparent);
	color: var(--dps-text-3); font-size: 11px;
}
.dps-dataDirValue {
	min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	font-family: var(--dps-font-mono); font-size: 11px; color: var(--dps-text-2);
	text-align: left;
}
.dps-dataDir .dps-iconBtn { width: 20px; height: 20px; }

.dps-main {
	min-width: 0; min-height: 0; overflow-y: auto;
	padding: 26px 30px 48px;
	scrollbar-width: thin;
}
.dps-pageHead {
	display: flex; align-items: flex-start; justify-content: space-between; gap: 20px;
	position: sticky; top: 0; z-index: 6;
	margin: -6px -6px 20px; padding: 10px 6px 14px;
	/* 不用 backdrop-filter：它会把吸顶页头提升为独立合成层，
	    在打开模态框时可能压住 fixed 遮罩；纯色 + 细线更可控。 */
	background: var(--dps-canvas);
	box-shadow: 0 1px 0 var(--dps-border-subtle);
}
.dps-pageHeadMain { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.dps-pageTitle {
	margin: 0; font-size: 22px; font-weight: 670; line-height: 1.25; letter-spacing: -0.01em;
	color: var(--dps-text); text-wrap: balance;
}
.dps-pageDesc { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dps-text-2); }
.dps-pageMeta { display: flex; align-items: center; gap: 8px; flex: none; padding-top: 2px; }
.dps-pageContent { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

/* 页签切换的轻微入场：只动 opacity/transform，减少重排。 */
.dps-tabPage { display: flex; flex-direction: column; gap: 16px; min-width: 0; padding-bottom: 8px; }
@keyframes dps-fade-in {
	from { opacity: 0; }
	to { opacity: 1; }
}

/* ============================================================================
 * 3. 基础控件
 * ========================================================================== */
.dps-stack { display: flex; flex-direction: column; gap: 14px; }
.dps-rowWrap { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; min-width: 0; }
.dps-inline { display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dps-grow { flex: 1 1 auto; min-width: 0; }
.dps-muted { color: var(--dps-text-2); }
.dps-faint { color: var(--dps-text-3); }
/* 安装目录等长路径：占满剩余宽度并省略，右侧徽章留在同一行；完整路径在 title 里。 */
.dps-pathText { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-hint { font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-warnText { color: var(--dps-warn); }
.dps-mono { font-family: var(--dps-font-mono); font-size: 12px; font-variant-ligatures: none; }
.dps-divider { height: 1px; background: var(--dps-border-subtle); margin: 14px 0; border: 0; }
.dps-error {
	color: var(--dps-danger); background: var(--dps-danger-soft);
	border: 1px solid color-mix(in srgb, var(--dps-danger) 30%, transparent);
	border-radius: var(--dps-radius-sm); padding: 9px 12px;
	font-size: 12.5px; white-space: pre-wrap; word-break: break-word;
}

/* 按钮：渐变为唯一的主操作，其余保持安静。 */
.dps-btn {
	appearance: none; border: 1px solid var(--dps-border-strong); background: var(--dps-surface);
	color: var(--dps-text); font: inherit; font-size: 13px; font-weight: 500; line-height: 20px;
	padding: 5px 12px; border-radius: var(--dps-radius-sm);
	display: inline-flex; align-items: center; justify-content: center; gap: 6px;
	cursor: pointer; white-space: nowrap;
	transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.dps-btn:hover:not(:disabled) { border-color: var(--dps-brand-line); color: var(--dps-brand); background: var(--dps-brand-soft); }
.dps-btn:active:not(:disabled) { transform: translateY(0.5px); }
.dps-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dps-btnPrimary {
	border-color: transparent; background: var(--dps-brand-grad); color: #fff;
	box-shadow: 0 6px 16px -8px color-mix(in srgb, var(--dps-brand) 70%, transparent);
}
.dps-btnPrimary:hover:not(:disabled) {
	color: #fff; filter: brightness(1.05); border-color: transparent;
	background: var(--dps-brand-grad); box-shadow: 0 8px 20px -8px color-mix(in srgb, var(--dps-brand) 75%, transparent);
}
.dps-btnDanger { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 38%, var(--dps-border)); }
.dps-btnDanger:hover:not(:disabled) { color: var(--dps-danger); border-color: var(--dps-danger); background: var(--dps-danger-soft); }
.dps-btnGhost { border-color: transparent; background: transparent; color: var(--dps-text-2); }
.dps-btnGhost:hover:not(:disabled) { background: color-mix(in srgb, var(--dps-text) 6%, transparent); border-color: transparent; color: var(--dps-text); }
.dps-btnSmall { padding: 3px 10px; font-size: 12px; line-height: 18px; }
.dps-btnTiny { padding: 1px 7px; font-size: 12px; line-height: 18px; }
.dps-btnIcon { padding: 5px; width: 30px; height: 30px; }
.dps-btnIcon.dps-btnSmall { width: 26px; height: 26px; padding: 3px; }
.dps-iconBtn {
	appearance: none; border: 1px solid transparent; background: transparent; color: var(--dps-text-3);
	width: 30px; height: 30px; border-radius: var(--dps-radius-sm); cursor: pointer;
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dps-iconBtn:hover:not(:disabled) { background: var(--dps-surface-3); color: var(--dps-text); }
.dps-iconBtn:disabled { opacity: 0.35; cursor: not-allowed; }
.dps-iconBtnDanger:hover:not(:disabled) { background: var(--dps-danger-soft); color: var(--dps-danger); }
.dps-iconBtnActive { color: var(--dps-brand); background: var(--dps-brand-soft); }

/* 表单 */
.dps-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dps-fieldRow { display: flex; flex-wrap: wrap; gap: 16px; }
.dps-fieldRow > .dps-field { flex: 1 1 220px; }
.dps-label { font-size: 12.5px; font-weight: 550; color: var(--dps-text-2); }
.dps-input, .dps-textarea, .dps-select {
	width: 100%; font: inherit; font-size: 13px; color: var(--dps-text);
	background: var(--dps-surface); border: 1px solid var(--dps-border-strong);
	border-radius: var(--dps-radius-sm); padding: 7px 10px; outline: none;
	transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dps-input:hover:not(:disabled), .dps-textarea:hover:not(:disabled), .dps-select:hover:not(:disabled) {
	border-color: color-mix(in srgb, var(--dps-brand) 40%, var(--dps-border-strong));
}
.dps-input:focus, .dps-textarea:focus, .dps-select:focus {
	border-color: var(--dps-brand); box-shadow: var(--dps-ring);
}
.dps-input:disabled, .dps-textarea:disabled, .dps-select:disabled {
	background: var(--dps-surface-2); color: var(--dps-text-3); cursor: not-allowed;
}
.dps-textarea { min-height: 84px; resize: vertical; line-height: 1.6; }
.dps-input::placeholder, .dps-textarea::placeholder { color: var(--dps-text-disabled); }
.dps-select { padding-right: 26px; }
.dps-search { max-width: 320px; }
.dps-check { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; cursor: pointer; min-width: 0; }
.dps-check input { accent-color: var(--dps-brand); width: 15px; height: 15px; margin: 0; flex: none; cursor: pointer; }
.dps-checkName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
/* 复选框标签内容保持一行：名字过长省略（完整名在 title 里），徽章不压缩、不换行 */
.dps-checkInline { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: nowrap; }
.dps-checkInline > .dps-mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dps-checkInline > .dps-badge { flex: none; }
/* 「全部启用」模式下被排除的条目：灰色删除线。用次级文字色保证可读，不新增元素、不改变布局。 */
.dps-excluded { color: var(--dps-text-2); text-decoration: line-through; }

/* 工具栏与搜索 */
.dps-toolbar {
	display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
	padding: 10px 12px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
}
.dps-toolbarMeta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dps-countChip {
	display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px;
	border-radius: 999px; background: var(--dps-surface-2); color: var(--dps-text-2);
	font-size: 12px; line-height: 18px; white-space: nowrap; font-variant-numeric: tabular-nums;
}
.dps-searchField {
	position: relative; display: flex; align-items: center; min-width: 180px; flex: 1 1 220px; max-width: 340px;
}
.dps-searchField .dps-searchIcon {
	position: absolute; left: 10px; top: 50%; transform: translateY(-50%);
	color: var(--dps-text-3); pointer-events: none; display: inline-flex;
}
.dps-searchInput {
	width: 100%; appearance: none; font: inherit; font-size: 13px; color: var(--dps-text);
	background: var(--dps-surface-2); border: 1px solid transparent;
	border-radius: 999px; padding: 6px 30px 6px 32px; outline: none;
	transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.dps-searchInput::placeholder { color: var(--dps-text-disabled); }
.dps-searchInput::-webkit-search-cancel-button, .dps-searchInput::-webkit-search-decoration { display: none; }
.dps-searchInput:hover { background: var(--dps-surface-3); }
.dps-searchInput:focus { background: var(--dps-surface); border-color: var(--dps-brand); box-shadow: var(--dps-ring); }
.dps-searchClear {
	position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
	appearance: none; border: none; background: transparent; color: var(--dps-text-3);
	width: 20px; height: 20px; border-radius: 50%; cursor: pointer;
	display: inline-flex; align-items: center; justify-content: center;
}
.dps-searchClear:hover { background: color-mix(in srgb, var(--dps-text) 10%, transparent); color: var(--dps-text); }

/* 徽章 */
.dps-badge {
	display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 999px;
	font-size: 11.5px; line-height: 18px; font-weight: 500; white-space: nowrap;
	border: 1px solid var(--dps-border); background: var(--dps-surface-2); color: var(--dps-text-2);
}
.dps-badgeOn { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 32%, transparent); background: var(--dps-ok-soft); }
.dps-badgeOff { color: var(--dps-text-2); }
.dps-badgeWarn { color: var(--dps-warn); border-color: color-mix(in srgb, var(--dps-warn) 34%, transparent); background: var(--dps-warn-soft); }
.dps-badgeDanger { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 32%, transparent); background: var(--dps-danger-soft); }
.dps-badgeBrand { color: var(--dps-brand); border-color: var(--dps-brand-line); background: var(--dps-brand-soft); }
.dps-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }

/* 提示条 */
.dps-notice {
	padding: 10px 12px; border-radius: var(--dps-radius-sm); font-size: 12.5px; line-height: 1.6;
	background: var(--dps-info-soft); color: var(--dps-text-2);
	border: 1px solid color-mix(in srgb, var(--dps-info) 22%, transparent);
}
.dps-noticeWarn { color: var(--dps-warn); background: var(--dps-warn-soft); border-color: color-mix(in srgb, var(--dps-warn) 28%, transparent); }
.dps-tabIntro { margin: 0; }
.dps-statusItem { display: inline-flex; gap: 6px; align-items: center; min-width: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-statusValue { color: var(--dps-text-2); font-family: var(--dps-font-mono); word-break: break-all; }

/* 空状态 */
.dps-empty {
	display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
	padding: 40px 20px; border: 1px dashed var(--dps-border-strong);
	border-radius: var(--dps-radius); background: color-mix(in srgb, var(--dps-text) 1.5%, transparent);
	color: var(--dps-text-2); text-align: center; font-size: 13px;
}
.dps-emptyIcon {
	display: inline-flex; align-items: center; justify-content: center;
	width: 40px; height: 40px; border-radius: 12px; margin-bottom: 2px;
	background: var(--dps-brand-soft); color: var(--dps-brand);
}
.dps-emptyTitle { font-size: 13.5px; font-weight: 550; color: var(--dps-text); }
.dps-emptyHint { display: block; max-width: 56ch; font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-emptyActions { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }

/* ============================================================================
 * 4. 卡片 / 列表 / 表格
 * ========================================================================== */
.dps-card {
	position: relative;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dps-cardAccent::before {
	content: ""; position: absolute; inset: 0 0 auto; height: 3px;
	border-radius: var(--dps-radius) var(--dps-radius) 0 0;
	background: var(--dps-brand-grad); opacity: 0.9;
}
.dps-sourceCardActive { border-color: var(--dps-brand-line); box-shadow: var(--dps-shadow-card), 0 0 0 1px var(--dps-brand-soft); }
.dps-cardHead {
	display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between;
	padding: 14px 16px; border-bottom: 1px solid var(--dps-border-subtle);
}
.dps-cardTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dps-cardTitle { margin: 0; font-size: 15px; font-weight: 620; color: var(--dps-text); }
.dps-cardSub { margin: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-cardActions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dps-cardBody { padding: 16px; }
.dps-subsection { margin-top: 6px; display: flex; flex-direction: column; gap: 10px; }
.dps-subTitle { margin: 0; font-size: 13px; font-weight: 620; color: var(--dps-text); display: flex; align-items: center; gap: 6px; }
.dps-subTitleRow { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.dps-subTitleRow > .dps-subTitle { margin: 0; }
.dps-sectionIcon { color: var(--dps-brand); display: inline-flex; }

/* 页面内的分区（来源列表、MCP、技能等共用）。 */
.dps-panelSection { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dps-panelSectionTitle {
	margin: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px;
	font-size: 14.5px; font-weight: 620; color: var(--dps-text);
}
.dps-panelSectionTitle > span:first-child { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
.dps-sectionCount { color: var(--dps-text-3); font-weight: 500; font-size: 12px; }
/* 窄抽屉里长计数不溢出标题：允许在自身宽度内换行并保持右对齐。 */
.dps-panelSectionTitle > .dps-sectionCount { min-width: 0; text-align: right; }

.dps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.dps-listItem {
	position: relative;
	display: flex; gap: 14px; align-items: flex-start; justify-content: space-between;
	padding: 14px 16px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.dps-listItem::before {
	content: ""; position: absolute; left: 0; top: 14px; bottom: 14px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-kind-color, var(--dps-brand)); opacity: 0.55;
}
.dps-listItem:hover { border-color: var(--dps-border-strong); box-shadow: var(--dps-shadow-hover); }
.dps-listItem:hover::before { opacity: 1; }
.dps-listItemStack { flex-direction: column; gap: 6px; }
.dps-listMain { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; padding-left: 4px; }
.dps-listHeader { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.dps-listName {
	font-size: 14px; font-weight: 600; color: var(--dps-text);
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
.dps-listDesc { font-size: 12.5px; color: var(--dps-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-listMeta {
	font-size: 11.5px; color: var(--dps-text-2);
	display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center;
}
.dps-listMeta > span { display: inline-flex; align-items: center; gap: 4px; }
.dps-listActions { display: flex; flex-wrap: wrap; gap: 4px; flex: none; align-items: center; align-self: center; }
.dps-kindPrompt { --dps-kind-color: var(--dps-brand); }
.dps-kindPlan { --dps-kind-color: #7c5cff; }
.dps-kindLayer { --dps-kind-color: #0f9f6e; }
.dps-kindSource { --dps-kind-color: #0b7bd4; }
.dps-kindMcp { --dps-kind-color: #0f9f6e; }
.dps-kindTrash { --dps-kind-color: var(--dps-danger); }

.dps-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.dps-tag {
	font-size: 11px; line-height: 17px; padding: 0 7px; border-radius: 5px;
	background: var(--dps-surface-2); color: var(--dps-text-3);
	border: 1px solid var(--dps-border-subtle);
}
.dps-tagAccent { background: var(--dps-brand-soft); color: var(--dps-brand); border-color: var(--dps-brand-line); }

.dps-details { margin-top: 2px; }
.dps-summary {
	cursor: pointer; color: var(--dps-text-2); font-size: 12.5px; user-select: none;
	display: inline-flex; align-items: center; gap: 4px; list-style: none;
}
.dps-summary::-webkit-details-marker { display: none; }
.dps-summary::before { content: "▸"; font-size: 10px; color: var(--dps-text-3); transition: transform 120ms ease; }
.dps-details[open] > .dps-summary::before { transform: rotate(90deg); }
.dps-summary:hover { color: var(--dps-text); }
.dps-detailsBody { padding: 10px 0 0; }

/* 附加信息浮层：展开不推挤文档流，点击外部 / Esc / 滚动自动收起。 */
.dps-disclosure { position: relative; display: inline-flex; max-width: 100%; }
.dps-disclosureBtn {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12px; line-height: 18px;
	display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px;
	border-radius: 6px; cursor: pointer; max-width: 100%;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-disclosureBtn:hover { background: var(--dps-surface-2); color: var(--dps-text); }
.dps-disclosureBtn[aria-expanded="true"] { color: var(--dps-brand); background: var(--dps-brand-soft); }
/* 计数本身即展开入口：外观与 .dps-badge 一致，只多了展开箭头与 hover/展开态。 */
.dps-disclosureBtnBadge {
	padding: 1px 8px; border-radius: 999px;
	border-color: var(--dps-border); background: var(--dps-surface-2); color: var(--dps-text-2);
	font-size: 11.5px; font-weight: 500; line-height: 18px; white-space: nowrap;
}
.dps-disclosureBtnBadge:hover { background: var(--dps-surface); color: var(--dps-text); }
.dps-disclosureBtnBadge[aria-expanded="true"] {
	color: var(--dps-brand); background: var(--dps-brand-soft);
	border-color: color-mix(in srgb, var(--dps-brand) 30%, transparent);
}
.dps-disclosurePanel {
	position: fixed; z-index: 1310; width: 360px; max-width: calc(100vw - 16px);
	max-height: min(320px, 60vh); overflow: auto; overscroll-behavior: contain;
	background: var(--dps-surface); color: var(--dps-text);
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	box-shadow: var(--dps-shadow-pop); padding: 10px 12px 12px;
	animation: dps-fade-in 140ms ease both;
	scrollbar-width: thin;
}
.dps-disclosureWide { width: 460px; }
.dps-disclosureTitle {
	font-size: 11.5px; font-weight: 600; letter-spacing: 0.03em; color: var(--dps-text-3);
	padding-bottom: 6px; margin-bottom: 8px; border-bottom: 1px solid var(--dps-border-subtle);
}
.dps-disclosureBody { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.dps-disclosureBody .dps-hint { font-size: 12px; }
.dps-disclosureBody .dps-table { font-size: 11.5px; }
.dps-disclosureBody .dps-table th,
.dps-disclosureBody .dps-table td { padding: 6px 8px; }
.dps-disclosureBody .dps-table td:first-child { white-space: nowrap; }
.dps-disclosureBody .dps-table td:last-child { white-space: nowrap; font-variant-numeric: tabular-nums; }
.dps-popoverStack { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dps-popoverStack .dps-mono { overflow-wrap: anywhere; }

.dps-tableWrap {
	overflow: auto; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface);
}
.dps-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.dps-table th, .dps-table td { text-align: left; padding: 8px 11px; border-bottom: 1px solid var(--dps-border-subtle); vertical-align: top; }
.dps-table th {
	background: var(--dps-surface-2); color: var(--dps-text-3); font-weight: 550; font-size: 11.5px;
	letter-spacing: 0.02em; white-space: nowrap; position: sticky; top: 0; z-index: 1;
}
.dps-table tbody tr:last-child td { border-bottom: none; }
.dps-table tbody tr:hover td { background: color-mix(in srgb, var(--dps-brand) 3%, transparent); }

/* ============================================================================
 * 5. 分段控件 / 技能组 / 网格勾选
 * ========================================================================== */
.dps-seg {
	display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); align-self: flex-start;
	box-shadow: inset 0 1px 2px rgba(16, 24, 40, 0.05);
}
.dps-segBtn {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12.5px; font-weight: 500;
	padding: 4px 11px; border-radius: calc(var(--dps-radius-sm) - 2px); cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease, filter 140ms ease;
}
.dps-segBtn:hover:not(:disabled) { color: var(--dps-text); background: var(--dps-surface); }
.dps-segBtn.dps-segBtnOn {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	border-color: var(--dps-glass-border);
	color: var(--dps-glass-ink); font-weight: 600;
	text-shadow: var(--dps-glass-ink-shadow);
	box-shadow: var(--dps-glass-shadow);
}
.dps-segBtn.dps-segBtnOn:hover:not(:disabled) {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	color: var(--dps-glass-ink);
	filter: saturate(1.12) brightness(1.04);
}
.dps-segBtn.dps-segBtnOn:active:not(:disabled) { filter: brightness(0.96); }
.dps-segBtn:disabled { opacity: 0.5; cursor: not-allowed; }
.dps-segBtn.dps-segBtnOn:disabled { opacity: 0.55; }
/* 作用域层块头的紧凑分段：贴在标题右侧，比常规分段小一档；
   非当前态压到三级文字色，让当前态的玻璃填充成为唯一焦点。 */
.dps-segCompact { gap: 1px; padding: 2px; }
.dps-segCompact .dps-segBtn { padding: 2px 10px; font-size: 12px; line-height: 18px; }
.dps-segCompact .dps-segBtn:not(.dps-segBtnOn) { color: var(--dps-text-3); }
.dps-segCompact .dps-segBtn:not(.dps-segBtnOn):hover:not(:disabled) { color: var(--dps-text); }
/* 块头：标题 + 「跟随上层 / 本层覆盖」，两者紧挨着；放不下时整体换行。 */
.dps-blockHead { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
/* 分段控件自带 align-self: flex-start，在行内要按整行居中，不跟着标题顶部跑。 */
.dps-blockHead > .dps-seg { align-self: center; }

.dps-skillGroups {
	display: flex; flex-direction: column; gap: 10px; max-height: 360px; overflow: auto;
	padding: 10px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); scrollbar-width: thin;
}
.dps-skillGroup {
	display: flex; flex-direction: column; gap: 4px;
	padding: 8px 10px; border-radius: var(--dps-radius-sm);
	background: var(--dps-surface); border: 1px solid var(--dps-border-subtle);
}
.dps-skillGroupHead { display: flex; flex-direction: column; gap: 2px; padding-bottom: 5px; border-bottom: 1px dashed var(--dps-border); }
.dps-skillGroupTitle { display: inline-flex; gap: 7px; align-items: baseline; font-weight: 550; }
.dps-skillGroupHint { margin-left: 23px; font-size: 11.5px; color: var(--dps-text-3); line-height: 1.5; }
.dps-skillGroupBody { display: flex; flex-wrap: wrap; gap: 2px 14px; padding: 4px 0 1px 23px; }
.dps-skillGroupBody .dps-check { padding: 1px 0; }
.dps-skillPath { font-size: 11px; word-break: break-all; }

/* 插件工具页：一个插件一张卡，工具小组按内容宽度并排，放不下才换行 */
.dps-toolGroups { display: flex; flex-wrap: wrap; gap: 8px; }
.dps-toolGroup {
	display: flex; align-items: center; max-width: 100%; min-width: 0;
	padding: 5px 10px; border: 1px solid var(--dps-border-subtle);
	border-radius: var(--dps-radius-sm); background: var(--dps-surface-2);
}
.dps-toolGroupHead {
	display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;
}
.dps-toolGroupTitle { display: inline-flex; align-items: center; gap: 7px; font-weight: 550; }
.dps-toolGroupName { font-weight: 550; }
.dps-checkGrid {
	display: flex; flex-wrap: wrap; gap: 4px 14px; max-height: 240px; overflow: auto;
	padding: 9px 11px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); scrollbar-width: thin;
}

/* ============================================================================
 * 6. 作用域页
 * ========================================================================== */
.dps-scopeTabs {
	display: flex; flex-wrap: wrap; gap: 2px; padding: 3px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); align-self: flex-start;
	box-shadow: inset 0 1px 2px rgba(16, 24, 40, 0.05);
}
.dps-scopeTab {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12.5px; font-weight: 500;
	padding: 5px 11px; border-radius: calc(var(--dps-radius-sm) - 2px);
	cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
	transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease, filter 140ms ease;
}
.dps-scopeTab:hover { color: var(--dps-text); }
.dps-scopeTab.dps-scopeTabActive {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	border-color: var(--dps-glass-border);
	color: var(--dps-glass-ink); font-weight: 600;
	text-shadow: var(--dps-glass-ink-shadow);
	box-shadow: var(--dps-glass-shadow);
}
.dps-scopeTab.dps-scopeTabActive:hover { color: var(--dps-glass-ink); }
.dps-scopeTabCount {
	padding: 0 6px; border-radius: 999px; background: var(--dps-surface-3); color: var(--dps-text-3);
	font-size: 10.5px; line-height: 16px; font-variant-numeric: tabular-nums;
}
.dps-scopeTab.dps-scopeTabActive .dps-scopeTabCount { color: var(--dps-glass-chip-ink); background: var(--dps-glass-chip-bg); }
.dps-scopeTabCountOrphan { color: var(--dps-danger); background: var(--dps-danger-soft); }
.dps-scopeTab.dps-scopeTabActive .dps-scopeTabCountOrphan { color: var(--dps-danger); background: var(--dps-glass-chip-bg); }
.dps-globalCreate {
	display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
	width: 100%; padding: 46px 20px;
	border: 1px dashed var(--dps-border-strong); border-radius: var(--dps-radius);
	background:
		radial-gradient(120% 100% at 50% 0%, color-mix(in srgb, var(--dps-brand) 8%, transparent), transparent 70%),
		var(--dps-surface);
	color: var(--dps-text); font: inherit; text-align: center; cursor: pointer;
	transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.dps-globalCreate:hover:not(:disabled) {
	border-color: var(--dps-brand);
	box-shadow: 0 12px 32px -18px color-mix(in srgb, var(--dps-brand) 55%, transparent);
}
.dps-globalCreate:disabled { cursor: not-allowed; opacity: 0.55; }
.dps-globalCreatePlus {
	display: inline-flex; align-items: center; justify-content: center;
	width: 48px; height: 48px; border-radius: 16px;
	color: #fff; background: var(--dps-brand-grad);
	box-shadow: 0 10px 24px -10px color-mix(in srgb, var(--dps-brand) 75%, transparent);
	transition: transform 160ms ease;
}
.dps-globalCreate:hover:not(:disabled) .dps-globalCreatePlus { transform: translateY(-1px) scale(1.04); }
.dps-globalCreateTitle { font-size: 14.5px; font-weight: 620; color: var(--dps-text); }
.dps-globalCreateHint { max-width: 52ch; font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-scopeRows { display: flex; flex-direction: column; gap: 8px; }
.dps-scopeRow {
	position: relative; display: flex; flex-direction: column; gap: 4px;
	padding: 11px 14px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.dps-scopeRow::before {
	content: ""; position: absolute; left: 0; top: 11px; bottom: 11px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-kind-color, var(--dps-brand)); opacity: 0.5;
}
.dps-scopeRow:hover {
	background: var(--dps-surface);
	border-color: var(--dps-brand-line);
	box-shadow: var(--dps-shadow-hover);
}
.dps-scopeRow:hover::before { opacity: 1; }
.dps-scopeRowLive { border-style: dashed; }
.dps-scopeRowOrphan { background: color-mix(in srgb, var(--dps-danger) 2%, var(--dps-surface)); }
.dps-scopeRowOrphan::before { background: var(--dps-danger); }
.dps-orphanGroup { margin-top: 10px; }
.dps-scopeRowLine { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
.dps-scopeRowTitleLine { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; min-width: 0; }
.dps-scopeRowTitle {
	font-size: 13.5px; font-weight: 620; color: var(--dps-text);
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dps-scopeTitleLink {
	appearance: none; border: none; background: transparent; padding: 0;
	color: var(--dps-text); font: inherit; font-size: 13.5px; font-weight: 620;
	cursor: pointer; display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%;
}
.dps-scopeTitleLink:hover { color: var(--dps-brand); }
.dps-scopeTitleLink svg { color: var(--dps-text-3); }
.dps-scopeTitleLink:hover svg { color: var(--dps-brand); }
.dps-scopeBadge {
	display: inline-flex; align-items: center; padding: 0 7px; border-radius: 999px;
	border: 1px solid var(--dps-border); background: var(--dps-surface-2);
	font-size: 10.5px; line-height: 17px; color: var(--dps-text-3); white-space: nowrap;
}
.dps-scopeBadgeLive { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 34%, transparent); background: var(--dps-ok-soft); }
.dps-scopeBadgeWarn { color: var(--dps-warn); border-color: color-mix(in srgb, var(--dps-warn) 34%, transparent); background: var(--dps-warn-soft); }
.dps-scopeRowMeta {
	display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
	font-size: 11.5px; color: var(--dps-text-3); min-width: 0;
}
.dps-scopeRowMeta .dps-mono { color: var(--dps-text-3); font-size: 11px; }
.dps-scopePlan {
	padding: 0 7px; border-radius: 5px; border: 1px solid var(--dps-border-subtle);
	background: var(--dps-surface-2); font-size: 11px; line-height: 17px; color: var(--dps-text-2);
	max-width: 100%; overflow-wrap: anywhere;
}
.dps-scopePlanNone { color: var(--dps-text-3); background: transparent; }
.dps-scopeTime { font-size: 11px; color: var(--dps-text-3); }
.dps-scopeRowActions { display: flex; flex-wrap: nowrap; gap: 4px; flex: none; align-items: center; }
.dps-orphanToolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.dps-scopePager {
	display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px;
	padding-top: 6px;
}
.dps-scopePagerBtn {
	min-width: 28px; height: 28px; padding: 0 7px; border: 1px solid var(--dps-border);
	border-radius: var(--dps-radius-xs); background: var(--dps-surface); color: var(--dps-text-2);
	font: inherit; font-size: 12px; line-height: 20px; cursor: pointer; font-variant-numeric: tabular-nums;
	transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
}
.dps-scopePagerBtn:hover:not(:disabled) { border-color: var(--dps-brand-line); color: var(--dps-brand); }
.dps-scopePagerBtnOn { border-color: transparent; background: var(--dps-brand-grad); color: #fff; font-weight: 600; }
.dps-scopePagerBtnOn:hover:not(:disabled) { color: #fff; }
.dps-scopePagerBtn:disabled { opacity: 0.4; cursor: not-allowed; }
.dps-scopePagerGap { padding: 0 2px; color: var(--dps-text-3); }
.dps-scopePagerSize, .dps-scopePagerJump {
	display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--dps-text-3);
}
.dps-scopePageSize { width: auto; padding: 3px 7px; font-size: 12px; }
.dps-scopeJumpInput { width: 56px; padding: 3px 7px; font-size: 12px; text-align: center; }

/* ============================================================================
 * 7. 浮层：模态框 / 抽屉 / toast
 * ========================================================================== */
/* 弹窗外壳：用原生 dialog 的 top layer，避免 fixed 被宿主祖先的
   transform / overflow / z-index 限制。 */
.dps-dialog {
	position: fixed; inset: 0; margin: auto;
	width: fit-content; height: fit-content;
	max-width: calc(100vw - 20px); max-height: calc(100vh - 20px);
	padding: 0; border: 0; background: transparent; color: var(--dps-text);
	overflow: visible;
}
.dps-dialog::backdrop {
	background: rgba(12, 18, 30, 0.42);
	backdrop-filter: blur(2px);
}
.dps-dialog[open] { animation: dps-fade-in 140ms ease both; }

/* 抽屉（shell.overlay 根级）仍用 fixed 遮罩。 */
.dps-panelBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(12, 18, 30, 0.42);
	backdrop-filter: blur(2px);
	display: flex; align-items: center; justify-content: center; padding: 20px;
	overscroll-behavior: contain;
}
.dps-modal {
	width: min(680px, calc(100vw - 40px)); max-height: calc(100vh - 40px); display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text); border-radius: var(--dps-radius-lg);
	box-shadow: var(--dps-shadow-pop); border: 1px solid var(--dps-border);
	overflow: hidden;
}
.dps-modalPreview { width: min(840px, calc(100vw - 40px)); height: min(680px, calc(100vh - 40px)); }
/* 新增 / 编辑表单弹层：比默认宽一档，高度按内容自适应（超长时 body 内滚动）。 */
.dps-modalWide { width: min(820px, calc(100vw - 40px)); }
.dps-modalSmall { width: min(480px, calc(100vw - 40px)); }
.dps-modalHead {
	display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
	padding: 15px 18px; border-bottom: 1px solid var(--dps-border-subtle);
	background: linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 6%, transparent), transparent);
}
.dps-modalTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dps-modalTitle { margin: 0; font-size: 15.5px; font-weight: 650; color: var(--dps-text); }
.dps-modalSub { margin: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-modalBody { padding: 18px; overflow: auto; min-height: 40px; overscroll-behavior: contain; scrollbar-width: thin; }
.dps-modalFooter {
	display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px;
	border-top: 1px solid var(--dps-border-subtle); background: var(--dps-surface-2);
}
.dps-closeIcon {
	appearance: none; border: 1px solid transparent; background: transparent; color: var(--dps-text-3); cursor: pointer;
	width: 28px; height: 28px; border-radius: var(--dps-radius-xs);
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-closeIcon:hover { color: var(--dps-text); background: var(--dps-surface-3); }

.dps-drawerBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(12, 18, 30, 0.32);
	display: flex; justify-content: flex-end; pointer-events: auto; overscroll-behavior: contain;
}
.dps-drawer {
	width: min(500px, 100vw); height: 100%; display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text);
	box-shadow: var(--dps-shadow-pop); border-left: 1px solid var(--dps-border);
}
.dps-drawerHead {
	display: flex; align-items: center; gap: 10px; justify-content: space-between;
	padding: 16px 18px; border-bottom: 1px solid var(--dps-border-subtle);
	background: linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 7%, transparent), transparent);
}
.dps-drawerTitleWrap { display: flex; align-items: center; gap: 9px; min-width: 0; }
.dps-drawerTitleMark {
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	width: 30px; height: 30px; border-radius: 9px;
	background: var(--dps-brand-soft); color: var(--dps-brand);
}
.dps-drawerTitle { margin: 0; font-size: 15px; font-weight: 650; }
.dps-drawerSub { margin: 1px 0 0; font-size: 11.5px; color: var(--dps-text-3); }
.dps-drawerBody { flex: 1 1 auto; overflow: auto; padding: 16px 18px; display: flex; flex-direction: column; gap: 18px; overscroll-behavior: contain; scrollbar-width: thin; }
.dps-drawerFooter {
	display: flex; flex-direction: column; gap: 7px; padding: 12px 18px;
	border-top: 1px solid var(--dps-border); background: var(--dps-surface-2);
}
.dps-saveBar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-start; }
.dps-saveBar .dps-btnPrimary { margin-left: auto; }
.dps-saveHint { font-size: 11.5px; color: var(--dps-text-3); text-align: left; }
.dps-saveDirty {
	font-size: 11.5px; color: var(--dps-warn); border: 1px solid color-mix(in srgb, var(--dps-warn) 32%, transparent);
	background: var(--dps-warn-soft); border-radius: 999px; padding: 1px 9px; line-height: 18px;
}
.dps-summaryCard {
	display: flex; flex-direction: column; gap: 10px; padding: 13px 14px;
	border: 1px solid var(--dps-brand-line); border-radius: var(--dps-radius);
	background:
		linear-gradient(135deg, color-mix(in srgb, var(--dps-brand) 7%, transparent), transparent 60%),
		var(--dps-surface);
}
.dps-summaryGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; }
.dps-summaryItem { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dps-summaryLabel { font-size: 10.5px; letter-spacing: 0.04em; color: var(--dps-text-3); }
.dps-summaryValue { font-size: 13px; font-weight: 550; color: var(--dps-text); overflow-wrap: anywhere; }
.dps-summaryHint { font-size: 11.5px; line-height: 1.55; color: var(--dps-text-3); }

.dps-toast {
	position: fixed; left: 50%; bottom: 30px; transform: translateX(-50%); z-index: 1300;
	max-width: min(560px, calc(100vw - 32px)); padding: 9px 14px; border-radius: 999px;
	background: var(--dsw-alias-toast-bg, #1e222b); color: var(--dsw-alias-toast-label, #f4f6fa);
	font-size: 12.5px; box-shadow: var(--dps-shadow-pop);
	display: inline-flex; align-items: center; gap: 8px;
	animation: dps-toast-in 200ms ease both;
}
@keyframes dps-toast-in {
	from { opacity: 0; transform: translate(-50%, 8px); }
	to { opacity: 1; transform: translate(-50%, 0); }
}

/* ============================================================================
 * 8. 会话输入框入口
 * ========================================================================== */
.dps-trigger {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dsw-alias-label-secondary, #4d5563);
	cursor: pointer; display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px;
	border-radius: 999px; font: inherit; font-size: 12.5px; line-height: 20px; flex: none; max-width: 180px;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-trigger:hover {
	color: var(--dsw-alias-label-primary, currentColor);
	background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
}
.dps-triggerLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-triggerDot {
	width: 6px; height: 6px; border-radius: 50%; flex: none;
	background: var(--dps-brand, #4d6bfe);
	box-shadow: 0 0 0 3px color-mix(in srgb, #4d6bfe 16%, transparent);
}

/* ============================================================================
 * 9. 预览
 * ========================================================================== */
.dps-previewMeta { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.dps-previewStat {
	display: inline-flex; align-items: baseline; gap: 5px; padding: 4px 10px;
	border-radius: var(--dps-radius-sm); background: var(--dps-surface-2);
	border: 1px solid var(--dps-border-subtle);
	font-size: 11.5px; color: var(--dps-text-3);
}
.dps-previewStat strong { font-size: 12.5px; font-weight: 650; color: var(--dps-text); font-variant-numeric: tabular-nums; }
.dps-sectionList { display: flex; flex-direction: column; gap: 8px; }
.dps-sectionRow {
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	padding: 10px 12px; background: var(--dps-surface);
}
.dps-sectionRowOff { opacity: 0.55; }
.dps-sectionHead { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; font-size: 12.5px; }
.dps-sectionHead > .dps-btn { margin-left: auto; }
.dps-sectionName { font-weight: 600; overflow-wrap: anywhere; }
.dps-sectionMeta { font-size: 11.5px; color: var(--dps-text-3); display: flex; flex-wrap: wrap; gap: 4px 12px; }
.dps-sectionText {
	margin: 8px 0 0; max-height: 400px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dps-font-mono); font-size: 11.5px; line-height: 1.6;
	background: var(--dps-surface-2); border-radius: var(--dps-radius-xs); padding: 10px;
	color: var(--dps-text-2);
}
.dps-code {
	margin: 0; max-height: 46vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dps-font-mono); font-size: 11.5px; line-height: 1.65;
	background: var(--dps-surface-2); border: 1px solid var(--dps-border-subtle);
	border-radius: var(--dps-radius-sm); padding: 12px; color: var(--dps-text-2);
}

/* ============================================================================
 * 10. 三段定制位编辑器
 * ========================================================================== */
.dps-placement { display: flex; flex-direction: column; gap: 12px; }
.dps-placementIntro { margin: 0; line-height: 1.55; }
.dps-slotCard {
	display: flex; flex-direction: column; gap: 9px; padding: 13px 14px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface);
	transition: border-color 140ms ease;
}
.dps-slotCardMuted { border-color: var(--dps-border-subtle); }
.dps-slotCardMuted .dps-slotTitle { color: var(--dps-text-2); }
.dps-slotCard:hover { border-color: var(--dps-border-strong); }
.dps-slotHead { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dps-slotTitle { font-size: 13.5px; font-weight: 620; color: var(--dps-text); }
.dps-slotBadge {
	font-family: var(--dps-font-mono); font-size: 10.5px;
	padding: 1px 8px; border-radius: 999px; color: var(--dps-text-3);
	background: var(--dps-surface-2); border: 1px solid var(--dps-border-subtle); white-space: nowrap;
}
.dps-slotHint { margin: 0; font-size: 11.5px; color: var(--dps-text-3); line-height: 1.55; }

/* ============================================================================
 * 11. 设置页容器（插件卡片页仍用）
 * ========================================================================== */
.dps-settings {
	padding: 20px 24px 40px; min-width: 0; min-height: 0; height: 100%;
	box-sizing: border-box; overflow-y: auto;
}
.dps-pageHeader { margin-bottom: 16px; }
.dps-overview {
	display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
}
.dps-overviewStats { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
.dps-overviewMeta { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 12px; color: var(--dps-text-3); }
.dps-pageTitleLegacy { margin: 0; font-size: 20px; font-weight: 650; color: var(--dps-text); }
.dps-pageSub { margin: 4px 0 0; color: var(--dps-text-2); font-size: 13px; }
.dps-statusBar {
	margin: 12px 0 18px; padding: 10px 12px; border: 1px solid var(--dps-border);
	border-radius: var(--dps-radius); background: var(--dps-surface);
	display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; font-size: 12px; color: var(--dps-text-3);
}
.dps-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--dps-border); margin-bottom: 0; }
.dps-tab {
	appearance: none; background: transparent; border: none; border-bottom: 2px solid transparent;
	color: var(--dps-text-3); font: inherit; font-size: 14px; padding: 8px 12px; cursor: pointer; margin-bottom: -1px;
	white-space: nowrap;
}
.dps-tab:hover { color: var(--dps-text); }
.dps-tabActive { color: var(--dps-text); border-bottom-color: var(--dps-brand); font-weight: 550; }

/* ============================================================================
 * 12. 响应式与动效降级
 * ========================================================================== */
@media (max-width: 980px) {
	.dps-management { display: flex; flex-direction: column; height: auto; min-height: 100%; }
	.dps-sidebar {
		position: sticky; top: 0; z-index: 20; flex: none;
		gap: 12px; padding: 12px 14px 10px; border-right: none;
		border-bottom: 1px solid var(--dps-border);
		background: var(--dps-surface);
		box-shadow: 0 8px 20px -18px rgba(16, 24, 40, 0.4);
		overflow: visible;
	}
	.dps-brandMark { width: 32px; height: 32px; border-radius: 10px; }
	.dps-brandTitle { font-size: 14px; }
	.dps-brandSub { display: none; }
	.dps-nav { flex-direction: row; gap: 12px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
	.dps-nav::-webkit-scrollbar { display: none; }
	.dps-navGroup { flex-direction: row; gap: 4px; align-items: center; }
	.dps-navGroupTitle { display: none; }
	.dps-navItem { width: auto; padding: 6px 10px; font-size: 13px; white-space: nowrap; }
	.dps-navItemActive::before { display: none; }
	.dps-navLabel { max-width: 140px; }
	.dps-sidebarFoot {
		margin-top: 0; flex-direction: row; align-items: center; gap: 10px;
		padding-top: 8px;
	}
	.dps-metricGrid { flex: none; width: auto; display: flex; gap: 6px; }
	.dps-metricMini { flex-direction: row; align-items: baseline; gap: 5px; padding: 3px 8px; }
	.dps-metricMiniValue { font-size: 13px; }
	.dps-metricMiniLabel { font-size: 11px; }
	.dps-dataDir { flex: 1 1 auto; min-width: 0; }
	.dps-main { overflow: visible; padding: 18px 16px 40px; }
	.dps-pageHead {
		position: static; margin: 0 0 16px; padding: 0;
		background: none; box-shadow: none;
	}
	.dps-pageTitle { font-size: 19px; }
	.dps-pageDesc { font-size: 12.5px; }
}
@media (max-width: 640px) {
	.dps-sidebar { padding: 10px 12px 8px; }
	.dps-pageHead { flex-direction: column; gap: 10px; }
	.dps-pageMeta { width: 100%; }
	.dps-fieldRow > .dps-field { flex-basis: 100%; }
	.dps-listItem { flex-direction: column; }
	.dps-listActions { align-self: flex-end; }
	.dps-listItem::before { top: 12px; bottom: auto; height: 18px; }
	.dps-scopeRowLine { align-items: flex-start; }
	.dps-scopeRowActions { flex-wrap: wrap; justify-content: flex-end; }
	.dps-scopePlan { max-width: 100%; }
	.dps-scopePager { justify-content: flex-start; }
	.dps-drawer { width: 100vw; }
	.dps-modalBackdrop { padding: 10px; }
	.dps-modal { max-height: calc(100vh - 20px); }
	.dps-toolbar { padding: 8px 10px; }
	.dps-searchField { max-width: none; flex-basis: 100%; }
	/* 窄屏：分段控件换到标题下一行并占满整行，两个 segment 等分，点击区域更大。 */
	.dps-blockHead { flex-direction: column; align-items: stretch; gap: 6px; }
	.dps-blockHead > .dps-subTitle { align-self: flex-start; }
	.dps-blockHead > .dps-seg { align-self: stretch; }
	.dps-blockHead > .dps-seg > .dps-segBtn { flex: 1 1 0; }
	.dps-summaryGrid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
	.dps-root *, .dps-root *::before, .dps-root *::after {
		animation-duration: 0.01ms !important;
		animation-iteration-count: 1 !important;
		transition-duration: 0.01ms !important;
	}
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

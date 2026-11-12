window.__ModuleLoader__.load({
	id: "dsh-prompt-scope",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/client/consts.ts
		/**
		* Client 半的常量：loader id、locale 命名空间与 Host 端点。
		*
		* @module dsh-prompt-scope/client/consts
		*/
		/** 稳定插件 id，必须与包名及 Host 侧一致。 */
		const ID = "dsh-prompt-scope";
		/** 本卡片文案的 locale 命名空间。 */
		const NS = "dshPromptScope";
		// src/client/locale.ts
		/**
		* 卡片文案：中文与英文两套，注册在 `dshPromptScope` 命名空间下。
		*
		* 当前只有骨架所需文案；功能实现时按需求书补充，并保持两种语言 key 完全一致。
		*
		* @module dsh-prompt-scope/client/locale
		*/
		/** 中文文案。 */
		const zh = {
			title: "提示词与能力作用域",
			description: "按会话选择模型收到的系统提示词、技能与 MCP。",
			placeholder: "功能实现中：提示词库、预设与作用域管理将在此面板提供。"
		};
		/** 英文文案。 */
		const en = {
			title: "Prompt & capability scope",
			description: "Choose the system prompt, skills and MCP each conversation receives.",
			placeholder: "In progress: prompt library, presets and scope management will live here."
		};
		// src/client/index.tsx
		/**
		* dsh-prompt-scope — Client 入口。
		*
		* 在侧栏「插件」页本插件卡片的 `plugins.bundle.config` 槽位注册一个占位面板：
		* 点击已安装插件列表中的本插件卡片即进入该页，`summary` 是列表里的一句话简介。
		*
		* 后续实现（按 docs/requirements.md）：设置页三个页签、会话侧输入框按钮与会话面板、
		* 最终提示词预览。所有数据经 Host 的 `/api/prompt-scope` 获取，Client 不直接读文件。
		*
		* @module dsh-prompt-scope/client
		*/
		/** 服务依赖：槽位注册表与 locale 服务。 */
		const inject = ["slots", "locale"];
		/** 列表里的一句话简介。 */
		function Summary(props) {
			return props.t("description");
		}
		/** 设置页占位。 */
		function Panel(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-page",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", { children: props.t("title") }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: props.t("description") }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dps-placeholder",
						children: props.t("placeholder")
					})
				]
			});
		}
		/** 注册本地化文案与设置页条目。 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), `${ID}: dictionaries`);
			ctx.effect(() => {
				ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
					name: "plugins.bundle.config",
					key: ID,
					locale: NS
				}, (props) => props.view === "summary" ? Summary(props) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Panel, { ...props })));
			}, `${ID}: plugins.bundle.config registration`);
		}
		exports.ID = ID;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map
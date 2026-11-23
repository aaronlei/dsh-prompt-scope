/**
 * Client 半的常量：loader id、locale 命名空间与 Host 端点。
 *
 * @module dsh-prompt-scope/client/consts
 */

/** 稳定插件 id，必须与包名及 Host 侧一致；同时用作槽位注册 id。 */
export const ID = "dsh-prompt-scope";

/** 本插件全部文案的 locale 命名空间。 */
export const NS = "dshPromptScope";

/** Host 侧管理接口；同源 POST，浏览器自动携带会话 cookie。 */
export const API_URL = "/api/prompt-scope";

/** 设置页里本插件的页签顺序（排在账号、通用等基础页之后）。 */

/** 输入框工具条按钮与会话浮层的注册顺序。 */
export const CONVERSATION_ORDER = 40;

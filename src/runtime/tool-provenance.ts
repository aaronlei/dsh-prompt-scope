/**
 * 运行时工具归属：在宿主 `ctx.tools.register()` 调用点记录调用方插件入口包名。
 *
 * 宿主 `getAll()` 只返回 ToolDefinition，不提供「由哪个插件注册」的元数据；
 * Cordis 的 Service 调用会保留调用方 ctx，因此包装运行中的 `register()` 就能在
 * 注册发生的那一刻读到 `this.ctx.fiber.entry.options.name`（Loader 入口的模块名，
 * 通常就是 npm 包名）。只覆盖包装之后发生的注册；更早的注册由插件源码扫描与
 * 现有启发式兜底。
 *
 * @module dsh-prompt-scope/runtime/tool-provenance
 */

/** 工具归属查询（运行时捕获或静态扫描）。 */
export interface ToolProvenanceLookup {
  packageOf(name: string): string | undefined;
}

const ORIGINAL = Symbol.for("cordis.original");

interface ToolLike {
  name: string;
}

interface FiberLike {
  entry?: { options?: { name?: unknown } };
}

interface CallerContextLike {
  fiber?: FiberLike;
}

interface ToolsServiceLike {
  register(...args: unknown[]): () => void;
  ctx?: CallerContextLike;
}

/** 运行时捕获的工具名 → 包名。同名重复注册以后一次为准。 */
export class RuntimeToolProvenance implements ToolProvenanceLookup {
  private readonly stacks = new Map<string, Array<{ packageName: string }>>();

  /**
   * 记录一次注册。
   *
   * @param name - 工具名。
   * @param packageName - 注册发起的插件入口名（Loader 的 `entry.options.name`）。
   * @returns 撤销本次记录的清理函数；重复注册同名工具时后一次覆盖前一次。
   */
  record(name: string, packageName: string): () => void {
    const entry = { packageName };
    const list = this.stacks.get(name) ?? [];
    list.push(entry);
    this.stacks.set(name, list);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = this.stacks.get(name);
      if (current === undefined) return;
      const index = current.lastIndexOf(entry);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.stacks.delete(name);
    };
  }

  /**
   * 最近一次注册的包名。
   *
   * @param name - 工具名。
   * @returns 包名；没有记录时 undefined。
   */
  packageOf(name: string): string | undefined {
    const list = this.stacks.get(name);
    return list?.[list.length - 1]?.packageName;
  }
}

/** 注册捕获句柄。 */
export interface ToolProvenanceCapture {
  /** 记录下来的归属。 */
  provenance: RuntimeToolProvenance;
  /** 恢复被包装的 `register`。 */
  dispose(): void;
}

/** 取调用方入口的模块名；loader 未挂 entry 的编程式注册没有归属。 */
function callerPackageName(ctx: CallerContextLike | undefined): string | undefined {
  const name = ctx?.fiber?.entry?.options?.name;
  return typeof name === "string" && name !== "" ? name : undefined;
}

/**
 * 安装 `tools.register` 包装，捕获后续注册的调用方入口。
 *
 * 直接包运行中的服务实例（而非导入的类）：profile 里可能解析到另一份
 * `@deepseek-ai/dsh-tools` 副本，改那个类的原型不会影响宿主正在用的实例。
 * 返回的清理函数只在包装仍是当前实现时恢复，避免覆盖后装的包装。
 *
 * @param ctx - 插件上下文（只读取 `ctx.tools`）。
 * @returns 捕获句柄；宿主没有可包装的 `register` 时返回空句柄。
 */
export function installToolProvenanceCapture(ctx: unknown): ToolProvenanceCapture {
  const provenance = new RuntimeToolProvenance();
  const noop: ToolProvenanceCapture = { provenance, dispose: () => {} };
  const tools = (ctx as { tools?: unknown } | undefined)?.tools;
  if (tools === undefined || tools === null || typeof tools !== "object") return noop;
  const raw = ((tools as Record<PropertyKey, unknown>)[ORIGINAL] ?? tools) as ToolsServiceLike;
  const original = raw.register;
  if (typeof original !== "function") return noop;
  const previous = Object.getOwnPropertyDescriptor(raw, "register");
  const wrapper = function (this: ToolsServiceLike, ...args: unknown[]): () => void {
    const tool = args[0] as ToolLike | undefined;
    const packageName = callerPackageName(this.ctx);
    const release = packageName === undefined || typeof tool?.name !== "string"
      ? undefined
      : provenance.record(tool.name, packageName);
    try {
      const dispose = original.apply(this, args);
      return () => {
        release?.();
        dispose();
      };
    }
    catch (error) {
      release?.();
      throw error;
    }
  };
  Object.defineProperty(raw, "register", {
    value: wrapper,
    configurable: true,
    writable: true,
  });
  let disposed = false;
  return {
    provenance,
    dispose() {
      if (disposed) return;
      disposed = true;
      const current = Object.getOwnPropertyDescriptor(raw, "register");
      if (current?.value !== wrapper) return;
      if (previous === undefined) Reflect.deleteProperty(raw, "register");
      else Object.defineProperty(raw, "register", previous);
    },
  };
}

/**
 * 项目级 `.agents/skills` 与用户自定义技能根的发现与读取。
 *
 * 扫描范围只含 DSH 自己不覆盖的部分：
 *   - 项目级：从会话 cwd 逐层向上到仓库根（含）的 `.agents/skills`；
 *   - 自定义根：配置与设置页追加的绝对路径。
 * 每个技能是 `<name>/SKILL.md`（YAML frontmatter 的 `name` + `description`，正文为指令）
 * 或平铺的 `<name>.md`。
 *
 * 发现的技能与宿主技能一样进入会话级开关与模型可见目录；同名技能以宿主已发现的为准（去重）。
 *
 * @module dsh-prompt-scope/runtime/openai-skills
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { SkillCandidate } from "@deepseek-ai/dsh-skill";

/** 本模块产出的来源标签（作为技能 source 展示）。 */
export type OpenAiSkillSource = "openai-project" | "openai-custom" | "skill-market";

/** 一个候选技能目录。 */
export interface SkillRoot {
	/** 目录绝对路径。 */
	path: string;
	/** 来源标签。 */
	source: OpenAiSkillSource;
	/** 同名冲突时的优先级（越小越优先）。 */
	rank: number;
}

/** 技能根解析选项。 */
export interface SkillRootOptions {
	/** 会话工作目录（用于项目级向上扫描）。 */
	cwd: string;
	/** 额外目录（绝对路径，来源按自定义处理）。 */
	extraRoots: readonly string[];
	/**
	 * 本插件「Skills 市场」安装的技能目录（绝对路径）；缺省时不扫描。
	 *
	 * 来源标记为 `skill-market`，与用户自定义根分开，便于单独排除或展示。
	 */
	installedRoot?: string;
}

/** 解析得到的自定义技能。 */
export interface DiscoveredSkill {
	/** kebab-case 技能名（frontmatter 的 name，回退目录名/文件名）。 */
	name: string;
	/** 一句话描述。 */
	description: string;
	/** 完整定义正文（已去掉 frontmatter）。 */
	content: string;
	/** SKILL.md 或平铺 .md 的绝对路径。 */
	path: string;
	/** 技能目录（相对资源基准）。 */
	directory: string;
	/** 来源标签。 */
	source: OpenAiSkillSource;
	/** 优先级。 */
	rank: number;
	/** 模型可见开关（frontmatter `disable-model-invocation`）。 */
	modelInvocable: boolean;
	/** 用户 `/` 调用开关（frontmatter `user-invocable`）。 */
	userInvocable: boolean;
	/** 可选的路由提示。 */
	whenToUse?: string;
}

/** 缓存条目。 */
interface CacheEntry {
	at: number;
	rootsKey: string;
	skills: DiscoveredSkill[];
}

/** 扫描缓存时长（毫秒）：技能目录通常很小，短 TTL 兼顾实时与开销。 */
const CACHE_TTL_MS = 2_000;

/** 目录扫描缓存（进程级；随插件卸载自然释放）。 */
const cache = new Map<string, CacheEntry>();

/** 重置缓存（测试用）。 */
export function resetSkillCache(): void {
	cache.clear();
}

/**
 * 解析项目级技能根：从 cwd 向上到仓库根（含 `.git` 的目录），逐层收集 `.agents/skills`。
 * 找不到仓库根时按 OpenAI 习惯只扫 cwd 一层。
 *
 * @param cwd - 会话工作目录。
 * @returns 从最具体到最宽的项目级根。
 */
export function projectSkillRoots(cwd: string): SkillRoot[] {
	const roots: SkillRoot[] = [];
	let current = resolve(cwd);
	const chain: string[] = [];
	let repoRoot: string | undefined;
	for (;;) {
		chain.push(current);
		if (existsSync(join(current, ".git"))) {
			repoRoot = current;
			break;
		}
		const parent = dirname(current);
		if (parent === current) break;
		current = parent;
	}
	const stop = repoRoot ?? chain[0]!;
	for (const directory of chain) {
		roots.push({ path: join(directory, ".agents", "skills"), source: "openai-project", rank: 150 });
		if (directory === stop) break;
	}
	return roots;
}

/**
 * 解析本次会话要扫描的补充技能根。
 *
 * 默认集合刻意**只包含 DSH 自己不覆盖的部分**：
 *   - 项目级：DSH 只扫最近项目根一层的 `.agents/skills`，本插件补 cwd 向上的逐层增量；
 *   - 用户自定义根：显式配置，只增不减。
 *
 * DSH 已覆盖的根（`~/.agents/skills`、`$DSH_HOME/skills`、`$DSH_BUNDLED_SKILL_DIR`、
 * 预设 `customSkillDirs`）由宿主的 `skill-filesystem` 提供，插件通过父 scope 读取，
 * 这里不重复扫描——重复扫会带来来源标签冲突与同名覆盖。
 *
 * @param options - cwd 与自定义根。
 * @returns 去重后的根列表。
 */
export function resolveSkillRoots(options: SkillRootOptions): SkillRoot[] {
	const roots = [...projectSkillRoots(options.cwd)];
	for (const extra of options.extraRoots) roots.push({ path: resolve(extra), source: "openai-custom", rank: 400 });
	if (options.installedRoot !== undefined && options.installedRoot.trim() !== "") {
		roots.push({ path: resolve(options.installedRoot), source: "skill-market", rank: 450 });
	}
	const seen = new Set<string>();
	return roots.filter((root) => {
		if (seen.has(root.path)) return false;
		seen.add(root.path);
		return true;
	});
}

/** 从 frontmatter 文本解析简单 YAML 键值（支持单行、折叠与字面块）。 */
export function parseFrontmatter(source: string): { fields: Map<string, string>; body: string } {
	const fields = new Map<string, string>();
	if (!source.startsWith("---")) return { fields, body: source.trim() };
	const end = source.indexOf("\n---", 3);
	if (end === -1) return { fields, body: source.trim() };
	const header = source.slice(3, end);
	const body = source.slice(end + 4).replace(/^\r?\n/, "").trim();
	const lines = header.split(/\r?\n/);
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (match === null) continue;
		const key = match[1]!.toLowerCase();
		let value = match[2]!.trim();
		if (/^[>|][+-]?$/.test(value)) {
			const parts: string[] = [];
			for (index += 1; index < lines.length; index += 1) {
				const next = lines[index] ?? "";
				if (next.trim() === "") {
					parts.push("");
					continue;
				}
				if (!/^\s+/.test(next)) {
					index -= 1;
					break;
				}
				parts.push(next.trim());
			}
			value = value.startsWith("|") ? parts.join("\n") : parts.join(" ").replace(/\s+/g, " ").trim();
		}
		fields.set(key, value.replaceAll(/^["']|["']$/g, ""));
	}
	return { fields, body };
}

/** 解析布尔 frontmatter 值；缺失时返回 `fallback`。 */
function flag(value: string | undefined, fallback: boolean): boolean {
	if (value === undefined) return fallback;
	return !/^(?:false|no|off|0)$/i.test(value.trim());
}

/** 技能名合法性（kebab-case）。 */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** 由 frontmatter 与正文构造一条技能；字段非法时返回 undefined。 */
function buildSkill(
	text: string,
	file: string,
	directory: string,
	root: SkillRoot,
	fallbackName: string,
): DiscoveredSkill | undefined {
	const { fields, body } = parseFrontmatter(text);
	const name = (fields.get("name") ?? fallbackName).trim();
	if (!SKILL_NAME.test(name)) return undefined;
	const description = (fields.get("description") ?? "").trim();
	if (description === "") return undefined;
	const whenToUse = fields.get("when-to-use")?.trim() || fields.get("when_to_use")?.trim() || undefined;
	return {
		name,
		description,
		content: body,
		path: file,
		directory,
		source: root.source,
		rank: root.rank,
		modelInvocable: !flag(fields.get("disable-model-invocation"), false),
		userInvocable: flag(fields.get("user-invocable"), true),
		...(whenToUse !== undefined && whenToUse !== "" ? { whenToUse } : {}),
	};
}

/** 读取目录形态的技能：`<dir>/SKILL.md`。 */
function readDirectorySkill(directory: string, root: SkillRoot): DiscoveredSkill | undefined {
	const file = join(directory, "SKILL.md");
	let text: string;
	try {
		if (!statSync(file).isFile()) return undefined;
		text = readFileSync(file, "utf8");
	}
	catch {
		return undefined;
	}
	return buildSkill(text, file, directory, root, directory.split(/[\\/]/).pop() ?? "");
}

/** 读取平铺形态的技能：`<root>/<name>.md`。 */
function readFlatSkill(file: string, root: SkillRoot): DiscoveredSkill | undefined {
	let text: string;
	try {
		if (!statSync(file).isFile()) return undefined;
		text = readFileSync(file, "utf8");
	}
	catch {
		return undefined;
	}
	return buildSkill(text, file, dirname(file), root, file.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "");
}

/** 扫描一个技能根目录。 */
function scanRoot(root: SkillRoot): DiscoveredSkill[] {
	let entries: import("node:fs").Dirent[];
	try {
		if (!statSync(root.path).isDirectory()) return [];
		entries = readdirSync(root.path, { withFileTypes: true });
	}
	catch {
		return [];
	}
	const skills: DiscoveredSkill[] = [];
	for (const entry of entries) {
		if (entry.name.startsWith(".")) continue;
		const full = join(root.path, entry.name);
		const discovered = entry.isDirectory()
			? readDirectorySkill(full, root)
			: entry.isFile() && /\.md$/i.test(entry.name)
				? readFlatSkill(full, root)
				: undefined;
		if (discovered !== undefined) skills.push(discovered);
	}
	return skills;
}

/**
 * 发现全部自定义技能（带 2s 缓存）。
 *
 * 同名技能按 rank 优先（项目级 > 自定义 > 用户级 > 管理级），跨根不合并。
 *
 * @param options - 根解析选项。
 * @returns 去重排序后的技能列表。
 */
export function discoverOpenAiSkills(options: SkillRootOptions): DiscoveredSkill[] {
	const roots = resolveSkillRoots(options);
	const rootsKey = roots.map((root) => `${String(root.rank)}:${root.source}:${root.path}`).join("|");
	const cached = cache.get("all");
	if (cached !== undefined && cached.rootsKey === rootsKey && Date.now() - cached.at < CACHE_TTL_MS) {
		return cached.skills;
	}
	const merged = new Map<string, DiscoveredSkill>();
	for (const root of roots) {
		for (const skill of scanRoot(root)) {
			const existing = merged.get(skill.name);
			if (existing !== undefined && existing.rank <= skill.rank) continue;
			merged.set(skill.name, skill);
		}
	}
	const skills = [...merged.values()].sort((left, right) => left.name.localeCompare(right.name));
	cache.set("all", { at: Date.now(), rootsKey, skills });
	return skills;
}

/** 把发现结果转成 registry 候选。 */
export function toCandidate(skill: DiscoveredSkill): SkillCandidate {
	const candidate: SkillCandidate = {
		name: skill.name,
		description: skill.description,
		invocation: { modelInvocable: skill.modelInvocable, userInvocable: skill.userInvocable },
		source: skill.source,
		provider: "prompt-scope:skills",
		rank: skill.rank,
		path: skill.path,
		resourceBase: { kind: "directory", path: skill.directory },
		locator: { kind: "openai-skill", path: skill.path, source: skill.source, rank: skill.rank },
		...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
	};
	return candidate;
}

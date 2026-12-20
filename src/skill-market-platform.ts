/**
 * 内置远程技能市场平台：skills.sh、SkillsMP、Tessl Registry。
 *
 * 三者都保存为 `skills-sh` 来源（同一个「技能市场」类型），由地址识别平台：
 * 平台自己的目录接口与 skills.sh 协议不同，运行时在 `SkillMarketService` 内
 * 按平台分派；客户端用同一份平台表决定搜索门槛与提示文案。
 *
 * 本模块只依赖 URL 解析，不带 Node 内建模块，浏览器端可以直接引用。
 *
 * @module dsh-prompt-scope/skill-market-platform
 */

/** 内置远程市场平台标识；未知地址按 `skills-sh` 兼容协议处理。 */
export type RemoteMarketPlatform = "skills-sh" | "skillsmp" | "tessl";

/** 一个内置远程市场的固定配置。 */
export interface RemoteMarketInfo {
	/** 平台标识。 */
	platform: RemoteMarketPlatform;
	/** 规范位置，也是默认来源的 `location`。 */
	defaultLocation: string;
	/** 默认来源名称。 */
	defaultName: string;
	/** 非空搜索词的最短长度。 */
	searchMin: number;
	/** 是否允许留空（留空显示默认目录或全部技能）。 */
	allowEmptyQuery: boolean;
}

/** 插件默认自带的三个远程技能市场（顺序即默认展示顺序）。 */
export const REMOTE_MARKETS: readonly RemoteMarketInfo[] = [
	{
		platform: "skills-sh",
		defaultLocation: "https://skills.sh",
		defaultName: "skills.sh",
		searchMin: 2,
		allowEmptyQuery: true,
	},
	{
		platform: "skillsmp",
		defaultLocation: "https://skillsmp.com",
		defaultName: "SkillsMP",
		searchMin: 1,
		allowEmptyQuery: false,
	},
	{
		platform: "tessl",
		defaultLocation: "https://tessl.io",
		defaultName: "Tessl Registry",
		searchMin: 1,
		allowEmptyQuery: true,
	},
];

/** 取 URL 主机名；非法地址返回 undefined。 */
function hostnameOf(location: string): string | undefined {
	try {
		return new URL(location).hostname.toLowerCase();
	}
	catch {
		return undefined;
	}
}

/** 平台匹配用的主机名集合（含常见别称与 API 域名）。 */
const PLATFORM_HOSTS: Record<RemoteMarketPlatform, readonly string[]> = {
	"skills-sh": ["skills.sh", "www.skills.sh"],
	skillsmp: ["skillsmp.com", "www.skillsmp.com"],
	tessl: ["tessl.io", "www.tessl.io", "api.tessl.io"],
};

/**
 * 按地址识别远程市场平台。
 *
 * 未知主机一律按 `skills-sh` 兼容协议处理，与改动前行为一致。
 */
export function remoteMarketPlatform(location: string): RemoteMarketPlatform {
	const host = hostnameOf(location);
	if (host === undefined) return "skills-sh";
	for (const platform of ["skillsmp", "tessl"] as const) {
		if (PLATFORM_HOSTS[platform].includes(host)) return platform;
	}
	return "skills-sh";
}

/** 取平台配置；未知主机按 skills.sh 兼容协议处理。 */
export function remoteMarketInfo(location: string): RemoteMarketInfo {
	const platform = remoteMarketPlatform(location);
	const info = REMOTE_MARKETS.find((market) => market.platform === platform);
	// REMOTE_MARKETS 覆盖全部平台，这里不会缺项；兜底保持类型收敛。
	return info ?? REMOTE_MARKETS[0]!;
}

/**
 * 把内置平台地址规范成其固定基础地址。
 *
 * 例如 `https://tessl.io/registry`、`https://api.tessl.io` 都规范成
 * `https://tessl.io`；未知主机返回 undefined（沿用调用方的市场地址规范化）。
 */
export function canonicalRemoteMarketLocation(location: string): string | undefined {
	const host = hostnameOf(location);
	if (host === undefined) return undefined;
	for (const market of REMOTE_MARKETS) {
		if (PLATFORM_HOSTS[market.platform].includes(host)) return market.defaultLocation;
	}
	return undefined;
}

/** 地址是否属于插件内置的默认市场。 */
export function isDefaultMarketLocation(location: string): boolean {
	return canonicalRemoteMarketLocation(location) !== undefined;
}

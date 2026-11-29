/**
 * 会话存在性对账测试：孤儿会话层的识别不能把「暂时读不到」当成「已删除」。
 *
 * 覆盖：
 *   1. 存档目录扫描只认会话目录，忽略锁文件；
 *   2. `sessionQuery` 优先，且并入存活 Agent；
 *   3. `sessionQuery` 失败时回退存档目录；
 *   4. 两个来源都不可用时返回 `known:false`，不标记任何孤儿；
 *   5. 只有会话层会被标记，工作区/全局层不受影响。
 *
 * 运行：node --test test/session-presence.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	collectArchiveSessionIds,
	dataDirBelongsToHome,
	markOrphanSessionLayers,
	resolveSessionPresence,
} from "../src/runtime/session-presence.ts";

/** 造一个只提供 `get()` 的宿主上下文。 */
function fakeCtx({ agents, sessionQuery } = {}) {
	return {
		get(name) {
			if (name === "agents") return agents;
			if (name === "sessionQuery") return sessionQuery;
			return undefined;
		},
	};
}

/** 建一个临时 DSH 用户目录并写入会话存档布局。 */
function setupHome(t) {
	const home = mkdtempSync(join(tmpdir(), "pscope-presence-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	mkdirSync(join(home, "sessions", "project-a", "session-a"), { recursive: true });
	mkdirSync(join(home, "sessions", "project-b", "uuid-child"), { recursive: true });
	writeFileSync(join(home, "sessions", "project-a", "session.lock"), "");
	return home;
}

test("collectArchiveSessionIds: 只收集会话目录，忽略锁文件与缺失根", (t) => {
	const home = setupHome(t);
	const ids = collectArchiveSessionIds(home);
	assert.deepEqual([...ids].sort(), ["session-a", "uuid-child"]);
	assert.equal(collectArchiveSessionIds(join(home, "missing")), undefined, "存档根不存在时必须返回未知");
});

test("resolveSessionPresence: sessionQuery 优先并并入存活 Agent", async () => {
	const ctx = fakeCtx({
		agents: { list: () => [{ id: "session-live" }] },
		sessionQuery: {
			listSessions: async () => [{ header: { id: "session-a" } }, { header: { id: "session-b" } }],
		},
	});
	const presence = await resolveSessionPresence({ ctx, home: "/nonexistent" });
	assert.equal(presence.known, true);
	assert.deepEqual([...presence.ids].sort(), ["session-a", "session-b", "session-live"]);
});

test("resolveSessionPresence: sessionQuery 失败时回退存档目录", async (t) => {
	const home = setupHome(t);
	const ctx = fakeCtx({
		agents: { list: () => [{ id: "session-live" }] },
		sessionQuery: { listSessions: async () => { throw new Error("index unavailable"); } },
	});
	const presence = await resolveSessionPresence({ ctx, home });
	assert.equal(presence.known, true);
	assert.deepEqual([...presence.ids].sort(), ["session-a", "session-live", "uuid-child"]);
});

test("resolveSessionPresence: 两个来源都不可用时 known=false", async () => {
	const presence = await resolveSessionPresence({ ctx: fakeCtx(), home: "/nonexistent" });
	assert.equal(presence.known, false);
	assert.equal(presence.ids.size, 0);
});

test("dataDirBelongsToHome: 只认 Home 内路径", () => {
	assert.equal(dataDirBelongsToHome("/home/u/.dsh", "/home/u/.dsh/prompt-scope"), true);
	assert.equal(dataDirBelongsToHome("/home/u/.dsh", "/home/u/.dsh"), true);
	assert.equal(dataDirBelongsToHome("/home/u/.dsh", "/home/u/.dsh2/prompt-scope"), false, "同前缀但不同目录不算");
	assert.equal(dataDirBelongsToHome("/home/u/.dsh", "/tmp/pscope"), false);
});

test("resolveSessionPresence: 数据目录在 Home 外时降级为未知", async () => {
	const ctx = fakeCtx({
		sessionQuery: { listSessions: async () => [{ header: { id: "session-a" } }] },
	});
	const crossHome = await resolveSessionPresence({ ctx, home: "/home/u/.dsh", dataDir: "/tmp/pscope" });
	assert.equal(crossHome.known, false, "多 Home 共用数据目录时不得判定孤儿");
	const sameHome = await resolveSessionPresence({
		ctx,
		home: "/home/u/.dsh",
		dataDir: "/home/u/.dsh/prompt-scope",
	});
	assert.equal(sameHome.known, true, "同一 Home 内正常对账");
});

test("markOrphanSessionLayers: 只标记会话层，未知时原样返回", () => {
	const layers = [
		{ scope: "global", key: "global", planId: null, overrides: {}, updatedAt: "" },
		{ scope: "workspace", key: "hash", planId: null, overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-gone", planId: null, overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-kept", planId: null, overrides: {}, updatedAt: "" },
	];
	const marked = markOrphanSessionLayers(layers, { known: true, ids: new Set(["session-kept"]) });
	assert.deepEqual(marked.orphaned, ["session-gone"]);
	assert.equal(marked.layers.find((layer) => layer.key === "session-gone")?.orphaned, true);
	assert.equal(marked.layers.find((layer) => layer.key === "session-kept")?.orphaned, undefined);
	assert.equal(marked.layers.find((layer) => layer.key === "global")?.orphaned, undefined, "非会话层不参与判定");

	const unknown = markOrphanSessionLayers(layers, { known: false, ids: new Set() });
	assert.deepEqual(unknown.orphaned, [], "清单不可用时不标记任何层");
	assert.equal(unknown.layers[2].orphaned, undefined);
});

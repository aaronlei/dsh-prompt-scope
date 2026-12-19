/**
 * 普通会话分叉的来源捕获测试。
 *
 * 运行：node --test test/fork-lineage.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ForkSourceTracker, installForkSourceCapture, wrapSessionDataCreate } from "../src/runtime/fork-lineage.ts";

/** 造一个只实现 create 的假 sessionData 服务。 */
function fakeService() {
	const calls = [];
	return {
		calls,
		async create(...args) {
			calls.push(args);
			const header = typeof args[0] === "string" ? { id: args[0] } : args[0];
			return { header };
		},
	};
}

test("ForkSourceTracker: 来源只消费一次，过期条目不再返回", () => {
	const tracker = new ForkSourceTracker(1000);
	tracker.remember("child-a", "parent-a", 1000);
	assert.equal(tracker.take("child-a", 1500), "parent-a");
	assert.equal(tracker.take("child-a", 1500), undefined, "take 应消费条目");

	tracker.remember("child-b", "parent-b", 1000);
	assert.equal(tracker.take("child-b", 2001), undefined, "超过 TTL 的来源按未记录处理");
});

test("wrapSessionDataCreate: 从 header + options.parentSource 捕获来源", async () => {
	const service = fakeService();
	const tracker = new ForkSourceTracker();
	const dispose = wrapSessionDataCreate(service, tracker);

	await service.create(
		{ id: "child", isSeeded: true },
		{ parentSource: { sessionId: "parent", endSeq: 3 } },
	);
	assert.equal(tracker.take("child"), "parent");

	await service.create({ id: "fresh" }, {});
	assert.equal(tracker.take("fresh"), undefined, "普通创建没有 parentSource 时不记录");
	dispose();
});

test("wrapSessionDataCreate: 兼容 create(id, meta, options) 重载", async () => {
	const service = fakeService();
	const tracker = new ForkSourceTracker();
	const dispose = wrapSessionDataCreate(service, tracker);

	await service.create("legacy-child", {}, { parentSource: { sessionId: "legacy-parent", endSeq: 1 } });
	assert.equal(tracker.take("legacy-child"), "legacy-parent");
	dispose();
});

test("wrapSessionDataCreate: 创建失败不留下来源", async () => {
	const service = {
		async create() {
			throw new Error("storage failed");
		},
	};
	const tracker = new ForkSourceTracker();
	const dispose = wrapSessionDataCreate(service, tracker);

	await assert.rejects(
		service.create({ id: "child" }, { parentSource: { sessionId: "parent", endSeq: 1 } }),
		/storage failed/,
	);
	assert.equal(tracker.take("child"), undefined);
	dispose();
});

test("wrapSessionDataCreate: 包装 Cordis 可追踪代理时改原服务实例，清理后恢复", async () => {
	class Service {
		async create(...args) {
			const header = typeof args[0] === "string" ? { id: args[0] } : args[0];
			return { header };
		}
	}
	const raw = new Service();
	const tracker = new ForkSourceTracker();
	const proxy = { [Symbol.for("cordis.original")]: raw };
	const dispose = wrapSessionDataCreate(proxy, tracker);

	await raw.create({ id: "child" }, { parentSource: { sessionId: "parent", endSeq: 1 } });
	assert.equal(tracker.take("child"), "parent");

	dispose();
	assert.equal(Object.getOwnPropertyDescriptor(raw, "create"), undefined, "没有既有自有 create 时应删除包装");
	await raw.create({ id: "after-dispose" }, { parentSource: { sessionId: "parent", endSeq: 1 } });
	assert.equal(tracker.take("after-dispose"), undefined);
});

test("installForkSourceCapture: 在 sessionData 可用时安装并在 effect 回收时撤销", async () => {
	const service = fakeService();
	const tracker = new ForkSourceTracker();
	let effectDispose;
	const ctx = {
		inject(services, callback) {
			assert.deepEqual(services, ["sessionData"]);
			callback({
				effect(fn) {
					effectDispose = fn();
					return effectDispose;
				},
				get(name) {
					assert.equal(name, "sessionData");
					return service;
				},
			});
		},
	};

	installForkSourceCapture(ctx, tracker);
	await service.create({ id: "child" }, { parentSource: { sessionId: "parent", endSeq: 1 } });
	assert.equal(tracker.take("child"), "parent");
	effectDispose();
	await service.create({ id: "after-dispose" }, { parentSource: { sessionId: "parent", endSeq: 1 } });
	assert.equal(tracker.take("after-dispose"), undefined);
});

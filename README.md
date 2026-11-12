# dsh-prompt-scope

DeepSeek Harness（DSH）插件：**按会话**管理模型收到的系统提示词、技能与 MCP。

- 每个对话可以有自己的提示词、技能名单与 MCP 名单；
- 对话开始前选择预设，对话中修改即时生效；
- 数据由插件自管，不依赖 `~/.agents` 下的 `AGENTS.md` / `rules` / `skills` 文件。

> 当前状态：**骨架阶段**。目录结构、构建链路、生命周期与契约测试已就位；业务逻辑按 `docs/requirements.md` 实现。

## 当前骨架包含

| 部分 | 位置 | 说明 |
|---|---|---|
| Host 入口 | `src/index.ts` | `apply(ctx, config)`，注入 `webServer` 后挂载路由 |
| 配置 | `src/config.ts` | Schemastery `Config`，非法值在加载期失败 |
| 路由 | `src/http.ts` | `/api/prompt-scope`，`x-dsh-plugin` + `connection.admit` 门禁，`ping` op |
| 存储 | `src/storage.ts` | 数据目录解析、原子写 JSON、备份轮转（骨架实现） |
| Client 入口 | `src/client/index.tsx` | 注册 `plugins.bundle.config` 设置页占位 |
| 契约校验 | `scripts/verify-client.mjs` | 校验 loader id 等于包名、`apply` 存在、槽位注册正确 |
| 测试 | `test/manifest.test.mjs` | 校验 manifest、patch 只插入自己、无硬编码绝对路径 |

## 开发

```sh
pnpm install
pnpm run build        # 产出 lib/index.js 与 lib/client.js
pnpm run typecheck
pnpm test             # manifest / patch 契约
pnpm run test:client  # 构建后校验 client 产物
```

## 安装到 DSH（开发期）

```sh
dsh plugin --profile web add /home/zl/dsh/dsh-prompt-scope
dsh --profile web --dump-config   # 确认只多出 prompt-scope 一行
dsh --profile web                 # 或重启现有的 dsh web
```

## 目录

```
src/            Host 与 Client 源码
scripts/        产物校验脚本
test/           契约测试（node:test）
docs/           需求与设计文档
cordis.patch.yml  bundle patch（只插入自己）
```

## 规则

1. 只插入自己的 patch 行，不覆盖任何他人行。
2. 不写 `~/.agents/AGENTS.md`，不改 profile 的 `cordis.patch.yml`。
3. 不写死绝对路径，不读写 `/root`。
4. 所有注册走 `ctx.effect`，卸载必须无残留。

## 文档

- [需求书](docs/requirements.md)

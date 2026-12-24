# AGENTS.md

## 1. 项目定调
Vue Vine（v2.0 开发线 `feat/v2`）是一种全新的 Vue 组件编写方式（单文件多组件函数 + `vine` 模板字符串），面向 Vue 3.6（含 Vapor 模式）、Vite 8 / Rolldown 与 TypeScript 7.1+ Content Mapper（`.vine`）。

## 2. 验证与闭环（Testing & Observability）
- **单包构建**：`NODE_ENV=production pnpm tsdown -F packages/<pkg>`（全量构建：`pnpm build`）
- **针对性单测**：`pnpm --filter <pkg-name> test --run`（全量单测：`pnpm test:unit`）
- **类型检查**：`pnpm --filter <pkg-name> typecheck`（全量：`pnpm typecheck`）
- **代码规范**：`pnpm lint`（自动修复：`pnpm lint:fix`）
- **Content Mapper 实测**：`pnpm --filter @vue-vine/content-mapper test --run`（含真实 `tsc@7.1.2 --runExternalCode` 端到端测试）
- **本地开发与浏览器验证**：`pnpm dev` 启动 `packages/e2e-vite`（默认端口 `3131`）；全量 E2E：`pnpm test:e2e`
- **VS Code / Cursor 插件调试**：在编辑器按 `F5` 运行 `Run Vine extension`（自动启动 `watch:ext` 并以 `packages/e2e-vite` 为工作区打开调试窗口）；排查扩展日志看 Output 面板的 `Vue Vine Extension` 与 `TypeScript` / `TypeScript 7` 频道。

## 3. 上下文指引（Context Routing）
请按需查阅对应抽屉，不要提前全量加载：
- 稳定需求与系统规约（2.0 架构契约、语法与协议边界）：查阅 `.agents/specs/`
- 背景说明与仓库架构参考：查阅 `.agents/docs/`
- 项目编码规范与约束：查阅 `.agents/rules/`
- 工程实施过程（重构、迁移、技术方案与验证）：查阅 `.agents/engineering/`
- 产品成果交付状态：GitHub Issues（https://github.com/vue-vine/vue-vine/issues），本仓库采用外部追踪模式，不建 `.agents/kanban/`
- 项目专属技能与工作流：查阅 `.agents/skills/`
- 内部工程工作进入 `.agents/engineering/`，不在本地创建 Kanban 卡片。

## 4. 绝对高压红线
1. 严禁在代码中硬编码任何 Token、密钥或凭据（发版统一走 GitHub Actions OIDC Trusted Publishing）。
2. 严禁未经用户明确确认执行强推（`git push --force`）、删除远端分支或发布正式包到 npm / VS Code Marketplace。
3. 严禁直接修改自动生成产物或锁文件绕过校验；源码单文件严格遵守 500 行红线（详见 `.agents/rules/coding-style.md`）。

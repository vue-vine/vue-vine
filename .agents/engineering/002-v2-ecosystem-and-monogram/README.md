# 002 Vue Vine 2.0 生态切换（.vine 全链路 + Monogram 语法 + 工程化打磨）

- 状态：done（Milestone 2/3/4 全部合并并通过完整 pre-commit + 独立审查，待作者终审后推送）
- 关联规格：无（完成后沉淀 2.0 `.vine` 语法与协议规约至 `.agents/specs/`）
- 关联产品卡片：GitHub Issues（外部追踪模式）

## 目标与范围
1. **Milestone 2（`.vine` 全链路切换）**：将 `e2e-vite`、`e2e-rsstack`、`create-vue-vine` 脚手架模板与 `nuxt-module` 全面切向 `.vine` + TS 7.1 Content Mapper（`tsc --noEmit --runExternalCode`），取代旧 `vue-vine-tsc` 检查路径。
2. **Milestone 3（Monogram 语法高亮）**：调研并引入 `johnsoncodehk/monogram`，用 TypeScript 语法定义生成 `.vine` 的 TextMate 语法，替代手写维护的正则 JSON。
3. **Milestone 4（工程化与 Rolldown 优化）**：清理 `tsdown` 告警与过时配置，在 `vite-plugin` 接入 Vite 8 / Rolldown 原生 hook `filter` 减少 JS 回调开销。

## 工程全貌
三条独立并行子线（目录完全隔离）完成后统一合并，并经过独立只读 Reviewer 审查与全量验证（build + unit + e2e + typecheck + lint）：
- `v2-vine-ext`：`packages/e2e-vite`、`packages/e2e-rsstack`、`packages/create-vue-vine`、`packages/nuxt-module`
- `monogram-syntax`：`packages/vscode-ext/grammar/` 与 `packages/vscode-ext/syntaxes/`
- `repo-tooling`：`tsdown.config.ts`、`packages/*/tsdown.config.ts`、`packages/vite-plugin/src/index.ts`

## 风险与回滚
- `monogram` 处于早期快速迭代期，先验证 npm 可用性与 TextMate 输出质量；若存在硬阻塞则保留现有已验证的 `.vine` 语法并给出客观调研结论。
- `packages/vscode-ext` 打包为 CommonJS 供 VS Code 加载，调整 `tsdown` 配置时必须验证 `pnpm local-pack-ext` 产物正常。

## 验证
- `pnpm build`、`pnpm test:unit`、`pnpm test:e2e`、`pnpm typecheck`、`pnpm lint`、`pnpm local-pack-ext`

# Vue Vine 仓库架构概览

Vue Vine 是一种允许在单文件内以函数形式定义多个 Vue 组件（返回 `vine\`...\`` 模板字符串）的编写方式，可与 Vue SFC（`.vue`）共存。

## 包划分

### 核心编译与语言工具（统一版本号）
- `packages/compiler`：Vue Vine 编译器（解析 → 单遍 AST 收集 → 校验 → 分析 → 转换，接入 `@vue/compiler-dom`、`@vue/compiler-vapor`、`@vue/compiler-ssr` 与 `postcss`）。
- `packages/content-mapper`：TypeScript 7.1+ Content Mapper（`@vue-vine/content-mapper`），通过 stdio JSON-RPC 将 `.vine` 转换为虚拟 `.ts` 与双向 Span Mappings，供原生 `tsc --runExternalCode` 与编辑器 TS 7 语言服务使用。
- `packages/language-service`：虚拟代码生成核心（基于 `@vue/language-core` 与 `muggle-string`），同时向 `content-mapper` 提供虚拟 TS 与映射来源。
- `packages/language-server`：编辑器语言服务器，承载 `.vine` 模板内的 HTML / CSS / Emmet / Folding 等非 TS 语言能力。
- `packages/vscode-ext`：VS Code / Cursor 扩展（语言注册、TextMate 语法高亮、图标、向 TS 7 扩展调用 `registerContentMappers`）。
- `packages/vue-vine`：主入口包，导出运行时辅助（`useDefaults`、Vibe 状态管理等）以及各构建工具集成入口。
- `packages/vite-plugin` / `packages/rspack-loader` / `packages/rsbuild-plugin` / `packages/nuxt-module`：Vite 8、Rspack / Rsbuild 2 与 Nuxt 4 构建集成。
- `packages/create-vue-vine`：项目脚手架 CLI。
- `packages/tsc`：1.x Volar 时代的 CLI 类型检查器（2.0 面向 TS 7.1+ 逐步由 `tsc --noEmit --runExternalCode` 替代）。

### 代码规范套件
- `packages/eslint-parser` / `packages/eslint-plugin` / `packages/eslint-config`：Vue Vine ESLint 解析器、规则集与预设配置。

### 验证与文档
- `packages/e2e-vite` / `packages/e2e-rsstack`：Playwright 端到端与 HMR 测试工程。
- `packages/docs`：VitePress 官方文档站。

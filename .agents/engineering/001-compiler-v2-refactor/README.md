# 001 编译器 2.0 架构重构（模块化 + ESTree / oxc-parser + 惰性 ts-morph 扩展）

- 状态：done（阶段 A/B/C/D 全部完成合并与独立审查，待作者终审后推送）
- 关联规格：无（重构完成后将稳定 IR 与编译契约沉淀至 `.agents/specs/compiler.md`）
- 关联产品卡片：GitHub Issues（待创建 2.0 追踪 issue 后补链）

## 目标与范围

### 要解决的问题
1. **超大单文件难以维护与把关**：当前 `packages/compiler/src/` 有 5 个文件超过 500 行红线（`analyze.ts` 1434 行、`validate.ts` 1331 行、`transform/steps.ts` 1033 行、`template/compose.ts` 652 行、`babel-helpers/ast.ts` 548 行），职责耦合且不利于审查。
2. **AST 与解析器现代化**：摆脱对 `@babel/parser` 与 `@babel/types` 的强绑定，统一到标准 **ESTree / TS-ESTree** 并接入 **`oxc-parser`**（实测纯解析快 2.66x，与 Vite 8 / Rolldown / oxlint 技术栈同源）。
3. **进一步压缩 `ts-morph` 触发面**：保留 `ts-morph` 惰性机制（仅构建期按需触发，IDE/Content Mapper 默认关闭），将**同文件内简单 `interface` / `type` props** 纳入静态 AST 快路径，减少不必要的 1.3s `ts-morph` 冷启动。

### 明确不做什么
- 不移除 `ts-morph`（TS 7 暂无 JS TypeChecker API，跨文件 `import type`、泛型与工具类型 props 仍由 `ts-morph` 精确解析）。
- 不改变 Vue Vine 现有宏语法语义与 Vapor / VDOM 运行时输出契约。
- 不在本单元内混做 Monogram 高亮或脚手架迁移（另建独立工程单元）。

## 工程全貌

本重构拆分为 **4 个可独立 Review 与验收的阶段**，每阶段完成后均需保证全量单测、类型检查与 E2E 全绿，再进入下一阶段：

1. **阶段 A — 源码模块化拆分（纯结构重构，不改行为）**：将 5 个超 500 行文件按职责拆分为清晰的小模块，确保全包所有源码文件 <= 500 行，方便后续 ESTree 迁移逐模块替换。
2. **阶段 B — 同文件简单类型 props 快路径**：在分析阶段支持直接从同文件 AST 解析简单 `interface Props { ... }` / `type Props = { ... }`（无泛型、无外部继承/交叉/工具类型时），跳过 `ts-morph` 初始化。
3. **阶段 C — 解除 `language-service` 对 Babel 特有字段的耦合**：将 `packages/language-service` 中对 `root.tokens`（`getIndexOfFnDeclLeftParen`）与 `@babel/types` 的直接依赖改为基于源码扫描与统一 AST 辅助函数。
4. **阶段 D — AST 抽象迁移至 ESTree + `oxc-parser`**：将 `packages/compiler`（及消费端 `language-service`）的 AST 节点层切换为 ESTree（`@oxc-project/types` + `estree-walker`），构建期使用 `oxc-parser`；IDE/Content Mapper 模式在 `oxc.errors.length > 0`（用户敲到一半的不完整代码）时提供可控容错策略。

## 技术方案

### 1. 模块化拆分方案（阶段 A，全员 <= 500 行）
- `validate.ts`（1331 行）→ `validate/`：
  - `index.ts`（入口调度与调试日志）
  - `macros.ts`（`vineProp` / `vineModel` / `vineEmits` / `vineSlots` / `vineStyle` / `vineExpose` / `vineOptions` / `vineValidators` 各自独立规则文件或按组拆分）
  - `component.ts`（组件函数签名、返回值、模板插值与外部宏校验）
- `analyze.ts`（1434 行）→ `analyze/`：
  - `index.ts`（顶层编排与单组件上下文初始化）
  - `props.ts`（形参解构、字面量/同文件类型快路径、`vineProp` 与 `ts-morph` 兜底）
  - `macros.ts`（`vineEmits` / `vineModel` / `vineSlots` / `vineExpose` / `vineOptions` / `vineValidators` / `vineStyle`）
  - `bindings.ts`（函数体、import、顶层声明绑定分析与 CSS vars）
- `transform/steps.ts`（1033 行）→ `transform/steps/`：
  - `macros.ts`（宏移除与 `vineProp` / `vineModel` / `vineEmits` / `vineExpose` 转换）
  - `props.ts`（props 定义与 `useDefaults` 代码生成）
  - `component.ts`（组件函数外壳、Vapor / VDOM setup 拼接与导出）
- `template/compose.ts`（652 行）→ 拆出 `template/vapor.ts` 与 `template/vdom.ts` 编译选项装配。
- `babel-helpers/ast.ts`（548 行）→ 演进为 `ast/` 目录（阶段 D 切换 ESTree 时原地替换为 `ast/parse.ts`、`ast/guards.ts`、`ast/query.ts`）。

### 2. `oxc-parser` 与 IDE 容错取舍（阶段 D）
- **构建路径（Vite / Rspack / CLI）**：统一走 `oxc-parser`（`parseSync`，输出标准 ESTree/TS-ESTree，无 Babel 依赖）。
- **IDE / Content Mapper 路径**：我们在前期实测中发现，`oxc-parser@0.150.0` 在不完整表达式（如 `const title = vineProp.\n return vine\`...\``）下会丢弃整个 `program.body`，导致编辑器补全失效。
  - **取舍**：`oxc.errors.length === 0` 时直接走 `oxc-parser` 零拷贝快路径；仅当 `ideMode` 且存在语法错误时，评估「按组件函数边界切分恢复」或「轻量 fallback」，在阶段 D 开始前先用真实编辑器用例实测决定，不牺牲 IDE 补全体验。

### 3. `ts-morph` 惰性边界（阶段 B）
- **保持惰性**：IDE/Content Mapper 默认 `tsMorphOptions.disabled = true`；构建期仅在遇到复杂 props 时才初始化。
- **新增快路径条件**：当 `props` 类型为 `TSTypeReference` 且在当前文件顶层存在对应的 `TSInterfaceDeclaration` 或 `TSTypeAliasDeclaration`（成员均为简单属性签名、无 `extends`/泛型/工具类型）时，直接走静态 AST 解析，零 `ts-morph` 开销；其余复杂场景无缝回落至 `ts-morph`。

## 风险与回滚
- **ESTree 字段差异风险**：Babel 与 ESTree 在字面量（`StringLiteral` vs `Literal`）、类型参数（`typeArguments` vs `typeParameters`）、位置信息（`loc` vs `start/end` + 惰性 `line-column`）上存在细微差异。通过阶段 A 先拆分模块化、阶段 D 配合全量 73+ 单测与 25 条 Playwright E2E 兜底，风险可控。
- **回滚策略**：四个阶段按独立 commit 推进在 `feat/v2` 分支，任意阶段发现回归可单步回退而不影响前面已验收的成果。

## 验证
- **单元测试**：`pnpm --filter @vue-vine/compiler test --run`、`pnpm --filter @vue-vine/language-service test --run`、`pnpm --filter @vue-vine/content-mapper test --run`、`pnpm test:unit`
- **类型与规范**：`pnpm typecheck && pnpm lint`
- **端到端验证**：`pnpm test:e2e`（Vite 8 + Vapor + HMR + Rsbuild）
- **行数门禁**：`wc -l packages/compiler/src/**/*.ts` 所有源码单文件 <= 500 行
- **性能基线对比**：基于 `packages/e2e-vite/src` 28 个真实文件，对比改造前后 `parse` / `validate+analyze` / `compileVineTypeScriptFile` 耗时及同文件 `interface Props` 场景的 `ts-morph` 触发次数。

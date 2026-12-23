# Coding Style & Repository Rules

## 语言与注释
- 所有源码注释统一使用**英文**；注释只描述现状与用途，不记录变更历史。
- 回复与讨论使用中文，结论先行，简明扼要。

## 设计与模块化原则
- 严格遵循 **SOLID**（单一职责、开闭、里氏替换、接口隔离、依赖倒置）与 **DRY**（提炼可复用函数与模块）。
- **单源码文件 500 行红线**：任何 TypeScript/JavaScript 源码文件（测试、Markdown 文档、CSS 样式、编译产物与锁文件除外）不得超过 500 物理行；新增逻辑若会导致超限，必须在交付前主动拆分为职责单一的子模块。
- 所有不依赖运行时动态状态的正则表达式必须 **hoist 到模块顶层**，避免在热路径或函数调用内重复创建。

## 外部依赖与文档查询
- 对项目中引用的外部库（Vue 3.6、TypeScript 7.1、Oxc、Monogram、Vite 8、Rolldown 等）不熟悉时，优先查阅官方文档或使用 Context7 MCP 核实，不凭记忆猜测 API。
- 依赖版本统一收口在根目录 `pnpm-workspace.yaml` 的 `catalogs` 中，满足 `pnpm/json-enforce-catalog` 校验。

---
layout: home

hero:
  name: "Vue Vine v2"
  text: "换种方式写 Vue！"
  tagline: "面向 Vue 3.6 Vapor、独立 .vine 后缀、TypeScript 7.1 Content Mapper 与 oxc-parser 打造"
  image:
    src: /vine-logo.png
    alt: Vue Vine
  actions:
    - theme: brand
      text: 开始体验 v2 Beta
      link: /zh/introduction/quick-start
    - theme: alt
      text: Why Vine
      link: /zh/introduction/why

features:
  - title: <div class="i-logos-vue"></div>&nbsp;面向 Vue 3.6 与 Vapor
    details: 全面适配 Vue 3.6，支持通过 vine.vapor`...` 编写 Vapor 模式组件，同时无缝兼容标准 VDOM 与 SFC。
  - title: <div class="i-logos-typescript-icon"></div>&nbsp;.vine + TS 7.1 Content Mapper
    details: 全新独立 .vine 文件后缀，原生接入 TypeScript 7.1 Content Mapper，告别 Volar 桥接，获得极速类型检查与双向跳转体验。
  - title: <div class="i-twemoji-high-voltage"></div>&nbsp;oxc-parser 高性能编译器
    details: 基于 Rust 编写的 oxc-parser 单遍解析与分析，配合 Vite 8 / Rolldown 原生 hook filter，构建速度大幅提升。
  - title: <div class="i-twemoji-magic-wand"></div>&nbsp;简明直觉的宏与 Monogram 高亮
    details: 继承并精简 Vue 宏机制（vineProp、vineEmits、vineSlots、vineModel、vineStyle），配套 Monogram 语法高亮。
---

<Recommend />

<Sponsors />

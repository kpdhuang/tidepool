# ADR-0001：端口与适配器（Ports & Adapters）

- 状态：已采纳
- 日期：2026-12-01

## 背景

项目最早的设计直接面向「NapCat + DSH」。但协议端（NapCat / SnowLuma / 自研）和模型提供方
（DSH / Ollama / 云端）都在快速变化，而其上游 SurfCore 是 Windows 绑定的，社区里已经有多次
协议端更替。如果把协议细节写进业务逻辑，任何一次替换都要重写核心。

## 决策

采用六边形架构：

- `src/core/`：领域对象与纯策略，**零 I/O**，不 import 任何协议库或模型 SDK。
- `src/ports/`：5 个我们自己的接口（Transport / Model / Storage / Clock / Tool）。
- `src/adapters/`：实现端口，可任意替换。
- `src/app/`：装配层，只做接线与串行化。

## 后果

- 优点：协议端、模型、存储可以独立替换；核心可单测；离线可回放。
- 代价：多一层抽象；早期接口可能设计不足，需要靠 ADR 记录演进。
- 约束：core 目录出现 `import` 第三方库即视为违规，由测试与评审拦截。

## 后续

真实适配器（NapCat / DSH）接入时只新增 `src/adapters/` 下文件，不修改 core。

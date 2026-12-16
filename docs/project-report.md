# EchoArchive 团队项目文档

[GitHub 仓库](https://github.com/LJK-sss/echo-archive)  
在线演示地址待部署后填写。

## 1. 项目概述与需求

EchoArchive 面向整理个人曲库和歌词的音乐爱好者。两条核心流程分别是筛选或场景点歌后入队播放，以及打开指定曲目的歌词、对照试听、校对、保存和导出。

## 2. 产品设计与架构

沿用[项目原型](../ui-preview.html)的侧栏、内容区和全局播放器结构。曲库、播放器、歌词和统计共享 Zustand 中的曲目数据。全局播放器持有唯一音频元素，歌词工作台通过 Store 调用播放和跳转。内置和导入曲目的歌词从持久化状态恢复，导入音频由浏览器的 IndexedDB 保存。

## 3. 系统实现与工程实践

- **成员 A 侧**：已完成全局底座与单一 `<audio>` 播放器（`GlobalPlayer`、`NowPlayingOverlay`、`PlayQueueDrawer`）、5 首真实压缩 MP3 演示样本与坏轨兜底样本、以及自动对轴实验室（`modules/align-lab`）与独立 Python GPU 对轴后端（`align-backend`，支持人声分离、TIFA/Whisper+TIFA/LRC 锚点对齐、真取消与健康度体检）。
- **成员 B 侧**：已完成曲库检索与本地导入、AI 语义点歌台、歌词工作台弹窗与统计面板。详细交互和接口见[成员 B 联调记录](./member-b-handoff.md)。

## 4. 工程协作与代码质量

双方按[项目计划](../PROJECT_PLAN.md)分模块维护，使用 PR 互审。改动沿用统一 TypeScript、ESLint 和 Prettier 配置，并通过 `.gitignore` 严格隔离后端虚拟环境、模型权重与缓存文件。

## 5. 测试与质量保障

单元测试（Vitest）覆盖共享 LRC、Store 边界、语种识别、全局播放器与对轴工作台（共 5 个测试套件、34 条用例全部通过）。Playwright 用例覆盖曲库入队及实际播放、非法歌词拒绝、保存后刷新复核和导出。

## 6. AI 协作与技术决策

记录以实际参与、成员判断和可复核结果为依据。见 [ACU 记录](./acu-log.md)和 [ADR 目录](./adr/)。

## 7. 项目总结与个人反思

待两位成员分别核实其贡献、技术取舍、验证过程与反思后补充。

## 8. 附录

安装、启动、构建和测试命令见 [README](../README.md)。共享曲目与播控接口见 [TypeScript 类型](../src/types/music.ts)。

# ADR-001：前端技术栈与状态管理方案选型

- **状态：** 已采纳 (Accepted)
- **日期：** 2026-12-10
- **决策人：** 成员 A、成员 B

## 1. 背景 (Context)

团队共 2 人，需在有限周期内完成课程 **【题目Ⅰ：完整型 Web 应用】**——《EchoArchive 沉浸式个人音乐库与智能场景点歌台》。系统要求具备较强的模块联动性（曲库检索、AI 点歌、歌词复核、全局播放器、统计看板共享同一套曲库和队列状态），并需要配套 TypeScript 静态检查、ESLint/Prettier 规范留痕、Vitest 单元测试、Playwright 自动化测试以及在线部署。

## 2. 备选方案 (Alternatives)

| 对比维度              | 方案 A：React 18 + TS + Zustand + Tailwind（本决策）                                       | 方案 B：Vue 3 + TS + Pinia + Tailwind                          | 方案 C：原生 HTML/JS + 手写模块                    |
| :-------------------- | :----------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------- |
| **课程契合度**        | 课程 PPT Slide 8 明确首推 React                                                            | 课程允许，次选                                                 | 工程化组织与测试维护成本高                         |
| **AI 协作与类型检查** | TSX 与 TypeScript 浑然一体，`tsc --noEmit` 可完整检查模板内所有 Prop 与状态引用            | Vue SFC 模板检查需额外 `vue-tsc`，部分宏语法在 AI 重构时易出错 | 缺少组件边界与强类型契约，2 人协作极易互相破坏接口 |
| **状态单测便利度**    | Zustand Store 是纯 TS 模块，可在 Vitest 中直接调用 `useMusicStore.getState()` 测试边界状态 | Pinia 依赖 `createPinia()` 与激活实例注入，测试略繁琐          | 全局变量耦合严重，难以隔离测试                     |
| **合并冲突风险**      | 各模块组件 + Tailwind 原子类完全内聚，几乎不碰公共样式文件                                 | `<style scoped>` 同样隔离良好，但团队成员对 React 生态更熟悉   | 多人修改共享 DOM 渲染逻辑冲突极高                  |

## 3. 比较依据与最终决定 (Decision)

最终选定 **React 18 + Vite 6 + TypeScript 5 + Tailwind CSS v3 + Zustand 5**，测试与质量栈选定 **Vitest + React Testing Library + Playwright + ESLint v9 + Prettier**。

## 4. 影响与约束 (Consequences)

- **正面影响：** 公共契约文件（`src/types/music.ts`、`src/store/useMusicStore.ts`）在第 0 天即可通过 TypeScript 锁定；成员 A 与成员 B 按 `src/modules/*` 物理目录隔离开发，合并冲突接近于零。
- **需注意的约束：** Tailwind CSS 类名较长，需配置 `eslint-config-prettier` 与统一的响应式断点规范，并在评审前由成员 B 统一抽查暗黑模式（`dark:`）适配一致性。

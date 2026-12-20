# EchoArchive（回声归档）

> 大学《Web 编程期末大作业（AI 协作的 Web 应用开发）》— **题目Ⅰ · 完整型 Web 应用**  
> 沉浸式个人音乐库、AI 智能场景点歌台、LRC 歌词时间轴在线复核与全局播放器。

## 项目文档与原型入口

[团队报告](docs/project-report.md) · [成员 B 报告](docs/member-b-report.md) · [答辩演练与样例](docs/defense.md)

- 新环境安装依赖后运行 `npm run setup:semantic` 准备本地中文模型。详见[智能分析与语义记忆](docs/智能分析与语义记忆.md)。

- **规划与 2 人防冲突分工书：** [`PROJECT_PLAN.md`](./PROJECT_PLAN.md)
- **可交互视觉原型（双击直接用浏览器打开）：** [`ui-preview.html`](./ui-preview.html)
- **过程留痕（ACU & ADR）：** [`docs/acu-log.md`](./docs/acu-log.md)、[`docs/adr/`](./docs/adr/)

## 技术栈

- **前端框架与构建：** React 18 + TypeScript 5 + Vite 6
- **样式与图标：** Tailwind CSS v3（支持 Dark Mode）+ Lucide React
- **状态与持久化：** Zustand 5 (`persist` 中间件同步 `localStorage`)
- **测试与工程规范：** Vitest + Testing Library + Playwright + ESLint v9 + Prettier

## 快速启动

> 浏览器测试独占 5197 端口并串行运行。若已安装 Chrome，可在 PowerShell 设置 `$env:ECHO_BROWSER = "chrome"` 后运行 `npm run test:e2e -- --reporter=line`，无需另装 Chromium。

> Windows PowerShell 若受执行策略限制，请使用 `npm.cmd` 替代 `npm`。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. 静态检查与代码规范
npm run typecheck
npm run lint
npm run format:check

# 4. 运行单元测试与端到端测试
npm run test
npx playwright install chromium   # 首次运行 E2E 前安装浏览器内核
npm run test:e2e

# 5. 生产构建
npm run build
```

## 演示音频说明

- `public/audio/song-01.wav` ~ `song-09.wav` 为本地合成的 12 秒柔和和弦演示音频，保证离线与在线部署均可 100% 稳定播放。
- 第 10 首曲目（`song-10`）**刻意指向缺失的** `/audio/broken-demo-track.wav`，用于在测试与现场答辩中真实触发 `<audio>` 加载失败告警 Toast 与自动跳过下一首的异常兜底流程。

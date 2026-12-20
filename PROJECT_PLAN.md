# EchoArchive（回声归档）— 项目规划与 2 人防冲突分工书

> **课程：** 《Web 编程期末大作业（AI 协作的 Web 应用开发）》  
> **选题类别：** **题目Ⅰ · 完整型 Web 应用**（2 人团队）  
> **产品定位：** 沉浸式个人音乐库与智能场景点歌台（参考粉丝向音乐归档站 `510.azi.live` 的清爽卡片流与底部全局播放器交互）  
> **仓库地址：** https://github.com/LJK-sss/echo-archive  
> **在线地址：** `（部署 Vercel 后填入在线访问 URL）`

---

## 一、题目Ⅰ合规性与评分维度对齐

对照课程要求（演示与答辩 **55 分** + 项目文档 **15 分** + 个人报告 **30 分** = 100 分），本项目围绕**单一核心业务领域（个人音乐归档与场景化播放管理）**构建 4 个强关联模块，共享同一份曲库元数据与全局播放队列状态：

| 课程基本要求（题目Ⅰ）    | 本项目落地设计                                                                                                                                                                   |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **① 明确产品定位与用户** | 面向音乐爱好者、轻度主播/学习者与粉丝归档整理者，解决“收藏分散、按心情找歌低效、歌词错漏与时间轴漂移难修正”问题。                                                                |
| **② ≥3 个相互关联模块**  | **曲库多维检索**、**AI 语义点歌台**、**歌词工作台弹窗**、**全局底部播放器与极简统计看板**（4 个模块强共享 `songs` 与 `queue` 状态）。                                            |
| **③ ≥2 条完整核心流程**  | **流程 A**：多维检索 / AI 语义匹配度排序点歌 → 推入队列 → 播放与统计闭环；**流程 B**：边听边校 → 单轨联动播控/毫秒级微调/错别字纠错/导出 `.lrc` → 持久化复核闭环。               |
| **④ 合理数据与状态管理** | Mock API 异步抽象层 (`musicApi.ts`) + Zustand 单一事实源 + `localStorage` 持久化 + 兼容 OpenAI 格式的大模型 API（`VITE_AI_API_URL` / `VITE_AI_API_KEY`）与本地规则降级双模机制。 |
| **⑤ 完整交互与异常反馈** | 搜索无结果空状态一键重置、拖动锁防进度条回弹、LRC 非法时间格式拦截与负值钳制、坏轨音频自动跳过并弹出 Toast 告警。                                                                |
| **⑥ 测试与在线部署**     | Vitest 单元测试（工具函数 + Store 状态边界）+ Playwright 端到端脚本测试 + ESLint/Prettier 零告警 + Vercel 在线访问。                                                             |

---

## 二、技术栈推荐与选型依据

### 推荐技术栈

**React 18 + Vite 6 + TypeScript 5 + Tailwind CSS v3 + Zustand 5 + Vitest + Playwright + ESLint / Prettier**

### 为什么选 React 18 + Zustand（对比 Vue 3 + Pinia）？

1. **课程契合度高**：课程指导明确推荐 React（Slide 8），与现代前端工程、TypeScript 严格类型推导契合度极高。
2. **AI 协作友好的类型契约**：React 函数组件 + TSX 没有模板字符串隐式上下文，TypeScript 编译期（`tsc --noEmit`）能直接拦截 90% 的 AI 生成接口不匹配问题。
3. **Zustand 零样板代码与易测性**：相比 Redux 或需要组件上下文注入的方案，Zustand Store 本质上是纯 TS 模块，可在 **Vitest 单测中直接导入 `useMusicStore.getState()`** 测试队列去重、歌词保存与坏轨跳过逻辑，不依赖渲染整棵组件树。
4. **双人协作友好**：Tailwind CSS + `darkMode: 'class'` 将样式内聚在各自模块组件中，避免多人修改全局 `.css` 文件引发 Git 冲突。

---

## 三、优化后的四大核心模块与边界异常处理清单

> 针对评审常见失分点（Slide 19：“仅测正常路径，边界、异常与失败状态缺失”），为每个模块明确定义**异常与边界兜底规则**：

| 模块                                                                       | 核心功能                                                                                                                                                                                                                                                         | 必须实现的交互细节与边界异常兜底                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 曲库总览与多维检索**<br>(`library`)                                   | 消费并响应 Store 筛选与侧边栏快捷歌单状态、关键词检索（**严格匹配 vs 模糊包含**）、单曲/整组入队、**本地音频导入与同名 `.lrc` 匹配**（展示形态与头图布局由成员 B 自由设计）                                                                                      | - **硬约束（状态联动与导入防护）**：必须消费并响应 `useMusicStore` 中的筛选与快捷歌单状态；支持严格/模糊检索、无结果空状态重置与队列防重；支持本地音频导入并标记 `isLocalBlob: true`（`persist` 刷新恢复时自动过滤，防坏轨）及获取 `durationSec`（未知或解析失败兜底为 `0` 展示 `--:--`）；全模块使用 `.glass-panel` / `.accent-*` 语义类，提示统一调用 `showToast(type, message)`，主内容底部预留安全间距不被播放器遮挡。<br>- **自由发挥区**：曲库展示形态（紧致列表 / 卡片 / 按专辑或歌手聚合视图）、头图区版式以及本地音频时长解析方式，均由成员 B 自主设计发挥。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **2. 场景化 AI 语义点歌台**<br>(`ai-dj` · 成员 B)                          | **真实大模型 API 语义分析与匹配度排序**（由成员 B 负责实现，含 `services/musicApi.ts`、`utils/aiMatcher.ts` 语义匹配引擎联调）：预设场景胶囊 + 多维模糊描述输入（如“雨天、悲情、男女对唱、木吉他”），输出 **0%–100% 匹配度**列表与一句话匹配理由，一键推入播放器 | - **上下文构建与兼容 OpenAI 接口**：前端将曲库每首曲目的「歌名、歌手、标签及完整歌词文本」拼接为上下文发送至兼容 OpenAI 格式的免费/低成本大模型 API（支持配置 `VITE_AI_API_URL`、`VITE_AI_API_KEY`、`VITE_AI_MODEL`），结合歌词意境与歌曲背景常识进行语义推理，按匹配度百分比（0%–100%）降序返回推荐列表及一句话理由。<br>- **双模式自动降级兜底**：未配置 Key、请求超时或接口异常时，自动静默降级至本地同义词与标签权重匹配引擎（`utils/aiMatcher.ts`），**绝不卡死或报错白屏**。<br>- **空输入与零命中兜底**：输入为空时拦截并调用 `showToast('warning', ...)` 提示；自然语言无法命中具体特征时，按默认高评分治愈向曲目兜底推荐并明确标注“默认兜底推荐”。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **3. 歌词工作台弹窗**<br>(`lyrics`)                                        | **纯前端人工校对 + 单轨联动播控**：复用 `src/utils/lrc.ts`，联动全局唯一 `<audio>` 进行试听与时间轴/文本校对，保存同步全局状态并支持导出 `.lrc`（内部排版与调时交互由成员 B 自由设计）                                                                           | - **硬约束（纯前端职责与算法共享）**：LRC 解析与当前行索引计算（`parseLrc`、`findActiveLrcIndex`、`shiftLrcOffset`、`validateLrcRaw`）由成员 A 封装在 `src/utils/lrc.ts`；成员 B 的 `lyrics/LyricsModal.tsx` **保持纯前端职责，只聚焦于人工时间轴微调与歌词文本纠错**，不涉及模型推理或后端通信，且与成员 A 全屏观赏歌词视图（`NowPlayingOverlay.tsx`）代码零重叠。<br>- **硬约束（单一全局 `<audio>` 防冲突协议）**：全站严格保持单一全局 `<audio>` 实例，**严禁在弹窗内新建 `<audio>` 元素**。弹窗打开时在 `useEffect` 中自动检测：若全局正在播放其他曲目，自动调用 `pause()` 并调用 `loadTrackPaused(song)` 切至目标曲目；弹窗内播控与试听统一调用全局 `play()` / `pause()` / `seek(timeInSeconds)` 并读取 `currentTime`、`isPlaying`、`currentSong`。<br>- **硬约束（保存校验与样式红线）**：保存时校验格式（时间负值自动钳制至 `00:00.00`）并调用 `updateSongLyrics(songId, newRawLrc)` 同步全局状态，支持导出 `.lrc` 文件；外框沿用 `.glass-modal` 与 `.accent-*` 语义类，反馈提示调用 `showToast(...)`。<br>- **自由发挥区**：弹窗内部排版、时间微调步长/快捷打点交互（如自定义快捷按钮、键盘微调、单句循环等）及标准 `.lrc` 导出格式细节，均由成员 B 自由设计实现。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **4. 全局播放器、侧边栏外观与统计看板**<br>(`player`、`Sidebar` & `stats`) | 固定悬浮底栏、播放/暂停/切歌、**`playMode`（列表循环/单曲循环/随机播放）**、进度条、音量、队列抽屉、CSS 律动均衡器、**点击封面展开全屏沉浸式播放浮层**、**深浅切换与随歌流转/多色氛围换肤**、**曲库数据统计看板（成员 B 自由设计）**                             | - **防重叠内边距**：主内容区统一预留 `pb-32`（128px），任何屏幕下底栏均不遮挡正文内容。<br>- **单一全局 `<audio>` 维护与播控暴露**：全站唯一 `<audio>` 实例由成员 A 在 `GlobalPlayer.tsx` 中维护，并通过 `useMusicStore` 向跨模块暴露 `play()`、`pause()`、`seek(timeInSeconds)`、`loadTrackPaused(song)` 及只读 `currentTime`、`isPlaying`、`currentSong`。<br>- **换肤与侧边栏歌单联动**：由成员 A 在 `Sidebar.tsx` + `useMusicStore.ts` 中通过 CSS 变量（`--accent`、`--aura-1/2/3`）驱动“深色/浅色”及“随歌流转/多色氛围主题”全站换肤；左侧“创建的歌单（快捷筛选分组）”点击后自动将 `activeTab` 切至 `'library'` 并更新 Store 中的 `filters`，成员 B 的 `LibraryView` 自动响应渲染。<br>- **播放模式 (`playMode`) 切换**：支持 `sequence`（列表循环）/ `single`（单曲循环）/ `shuffle`（随机播放，队列 >1 首时防连续命中同一首），并由 Vitest 单元测试覆盖。<br>- **全屏沉浸式播放浮层（视图隔离）**：成员 A 在 `player/NowPlayingOverlay.tsx` 中复用 `src/utils/lrc.ts` 的 `parseLrc` 与 `findActiveLrcIndex` 渲染“大字居中沉浸式观赏歌词”；点击底栏左侧封面缩略图时在当前页面上方平滑展开（不切换路由，保活 `<audio>` 实例不中断），双栏展示（左栏大封面/进度/音量 + 右栏大字居中高亮滚动歌词点击 seek），顶部提供向下收起按钮与 `Esc` 快捷键退出。<br>- **进度条拖动锁 (`isDragging`)**：用户拖拽进度条期间锁定局部预览时间，忽略 `<audio>` 的 `timeupdate` 事件回弹，松手后再执行 seek。<br>- **坏轨自动跳过 + 死循环保护**：曲库内置 1 首专用坏轨测试样本（`/audio/broken-demo-track.wav`），触发 `onError` 时调用 `showToast('warning', ...)` 告警并自动跳至下一首；记录本轮连续失败集合，若队列全部不可播则停止自动跳转并暂停，防止死循环。<br>- **统计看板（`stats` · 成员 B）**：只读消费 Store 中的 `songs` 数据（如 `playCount`、语种、情绪标签、`lyricsStatus` 等），外框复用 `.glass-panel` 语义类；统计维度、可视化图表样式与趣味指标展示由成员 B 自主创意设计。 |
| **5. 自动对轴实验室**<br>(`align-lab` · 成员 A)                            | **成员 A 负责的核心实现模块**：作为左侧边栏独立导航入口，负责本地音频与歌词自动对齐模型联调/智能校准、校准前后时间轴对比展示及一键写回曲库 `updateSongLyrics`                                                                                                    | - **模块独立与职责定位**：从成员 B 的歌词工作台弹窗中彻底剥离，作为左侧边栏独立页面入口（`src/modules/align-lab/`）由成员 A 负责核心实现，与成员 B 的纯前端人工校对弹窗（`LyricsModal`）完全解耦。<br>- **功能范围**：负责本地音频与歌词自动对齐模型联调/智能校准、原始偏移 LRC 与模型校准歌词（`alignedLrcRaw`）校准前后时间轴同步差异对比展示，以及一键写回曲库（调用 `updateSongLyrics` 更新曲库状态并同步全局）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

---

## 四、系统数据流与核心业务流程（Mermaid）

### 4.1 系统架构与状态流转图

```mermaid
flowchart LR
    subgraph DataLayer["数据与统一请求层（契约锁定）"]
        Mock["mockSongs.ts<br/>(15-20首真实MP3+翻唱对比LRC+坏轨演示)"]
        Api["musicApi.ts<br/>(OpenAI兼容大模型语义排序 / 本地降级)"]
        LS[("LocalStorage<br/>echo-archive-storage")]
    end

    subgraph StoreLayer["全局状态中心（Zustand · 契约锁定）"]
        Store["useMusicStore (单一全局audio播控中枢)<br/>songs(含isLocalBlob过滤) / queue / currentSongId / currentSong / playMode<br/>play() / pause() / seek(timeInSeconds) / loadTrackPaused(song)<br/>activeTab / activeShortcutId / lyricsModalSongId / isPlaying<br/>currentTime / filters / theme / stylePreset / showToast"]
    end

    subgraph Modules["业务模块（物理文件隔离）"]
        M0["壳层: 侧边栏与全局提示<br/>Sidebar & ToastContainer (成员A)"]
        M1["模块1: 曲库检索<br/>LibraryView (成员B)"]
        M2["模块2: AI语义点歌台<br/>AiDjPanel (成员B)"]
        M3["模块3: 纯前端歌词工作台弹窗<br/>LyricsModal (成员B)"]
        M4["模块4A: 单一全局audio播放器与全屏浮层<br/>GlobalPlayer & NowPlayingOverlay (成员A)"]
        M5["模块4B: 统计看板<br/>StatsDashboard (成员B)"]
        M6["模块5: 自动对轴实验室<br/>AlignLab (成员A · 侧边栏独立入口)"]
    end

    Mock --> Store
    Api --> Store
    Store <--> LS

    M0 -- "activeTab / 快捷歌单filters / theme / stylePreset / showToast" --> Store
    M1 -- "addImportedSongs / openLyricsModal / playSong / addManyToQueue / showToast" --> Store
    M2 -- "requestAiPlaylist -> playQueue / showToast" --> Store
    M3 -- "pause / loadTrackPaused / play / seek / updateSongLyrics / closeLyricsModal" --> Store
    M4 -- "维护唯一<audio> · timeupdate / nextSong / handleAudioError / incrementPlayCount" --> Store
    M5 -. "读取 songs playCount & lyricsStatus" .- Store
    M6 -- "对齐模型联调/智能校准 -> updateSongLyrics" --> Store
```

### 4.2 核心业务流程 A：大模型语义点歌 / 多维检索 → 队列播放与统计闭环

```mermaid
sequenceDiagram
    actor User as 用户
    participant View as AI点歌台(B) / 曲库检索(B)
    participant API as musicApi (OpenAI兼容API / 本地降级)
    participant Store as useMusicStore (Zustand)
    participant Player as GlobalPlayer (A)
    participant Stats as StatsDashboard (B)

    User->>View: 输入“雨天、悲情、男女对唱、木吉他”或切换严格/模糊筛选
    View->>API: 携带曲库歌名/歌手/标签/完整歌词上下文请求语义推理（异常则本地降级）
    API-->>View: 返回按匹配度(0%-100%)降序排列的歌单与一句话推荐理由
    User->>View: 点击“一键推入播放器”或“全部加入队列”
    View->>Store: 调用 playQueue(songs) / addManyToQueue(songs)
    Store->>Player: 更新 queue & currentSongId，触发音频加载
    alt 真实 MP3 音轨正常加载
        Player->>Store: 触发播放并调用 incrementPlayCount(songId)
        Store->>Stats: playCount 持久化写入 LocalStorage，统计看板实时刷新
    else 演示坏轨样本加载失败
        Player->>Store: 触发 handleAudioError(songId)
        Store-->>User: 弹出 Toast 告警：“音频加载失败，已自动跳过”
        Store->>Player: 自动切换至队列下一首有效曲目（全坏则停止防死循环）
    end
```

### 4.3 核心业务流程 B：边听边校 → 单轨防冲突播控、毫秒微调与导出 `.lrc` 闭环

```mermaid
sequenceDiagram
    actor User as 用户
    participant Player as GlobalPlayer唯一<audio>(A)
    participant Modal as 歌词工作台 LyricsModal (B)
    participant LRC as utils/lrc.ts (A)
    participant Store as useMusicStore (Zustand)
    participant Library as LibraryView & Stats (B)

    User->>Modal: 点击某首歌曲“歌词/复核”打开工作台弹窗
    Modal->>Store: useEffect 检测全局是否正播放其他曲目
    alt currentSong.id !== 目标曲目.id
        Store->>Player: 调用 pause() 暂停原曲目，并调用 loadTrackPaused(targetSong) 就绪单轨
    end
    Player->>Store: 持续同步 currentTime、isPlaying、currentSong（工作台只读消费）
    Modal->>LRC: 调用 findActiveLrcIndex(lines, currentTime) 同步高亮当前句
    LRC-->>Modal: 高亮并随进度滚动
    User->>Modal: 使用自定义播控（播放/暂停/拖动进度/点击歌词行试听）
    Modal->>Store: 调用全局 play() / pause() / seek(timeInSeconds) 控制唯一<audio>
    User->>Modal: 使用自主设计的调时与文本纠错交互修改时间轴或错别字
    Modal->>LRC: 负值钳制至 00:00.00 + validateLrcRaw 格式校验
    User->>Modal: 点击保存或导出 .lrc 文件
    Modal->>Store: updateSongLyrics(songId, newRawLrc) 并触发 showToast
    Store->>Library: 持久化至 LocalStorage，lyricsStatus 更新为 reviewed
    Library-->>User: 曲库状态变为“已复核”，统计看板实时更新
```

---

## 五、文件级物理隔离的 2 人“零合并冲突”分工表

### 5.1 物理目录隔离架构

> 规则：**成员 A 与成员 B 拥有完全互斥的业务模块目录**；共享文件仅包含“第 0 天冻结的契约文件”与极薄的壳组件（`App.tsx`），日常开发无需修改同一文件。

```text
echo-archive/
├── docs/                                # [成员B主导汇总，双方共同追加] 过程证据与项目文档
│   ├── acu-log.md                       #   双方各自的 ACU 协作记录表
│   └── adr/                             #   ADR 技术决策记录
├── public/audio/                        # [共享静态资源-成员A负责准备] 15–20首真实轻量化 MP3 样本（多语种/多情绪/对唱/翻唱）
├── src/
│   ├── types/music.ts                   # [共享契约-锁定] 核心 TS 类型(含 Song.isLocalBlob / alignedLrcRaw / PlayMode)与 Store 接口定义
│   ├── data/mockSongs.ts                # [共享契约-锁定] 15–20首真实曲库（含1–2首翻唱偏移LRC与校准对比歌词 + 1首坏轨演示）
│   ├── store/useMusicStore.ts           # [共享契约-锁定] Zustand 全局状态中心（禁止成员B直接修改）
│   ├── index.css                        # [共享样式-冻结锁定] 第0天由成员A写入 .glass-*/.accent-*/.eq-* 并冻结，开发期禁止改动
│   ├── App.tsx                          # [共享入口-预挂载锁定] 第0天一次性预挂载全部模块占位，禁止开发期改动
│   ├── components/                      # [成员A维护壳组件] Sidebar.tsx(导航+快捷歌单+换肤控制台), ToastContainer.tsx(全局Toast收口)
│   ├── utils/                           # lrc.ts([成员A专属] 共享纯函数: parseLrc/findActiveLrcIndex 等), aiMatcher.ts([成员B专属] 语义匹配引擎)
│   ├── services/                        # [成员B专属] musicApi.ts(OpenAI兼容大模型上下文请求 + 本地降级)
│   ├── modules/
│   │   ├── player/                      # [成员A专属] GlobalPlayer.tsx(维护唯一<audio>+playMode切换), NowPlayingOverlay.tsx(全屏沉浸浮层)
│   │   ├── ai-dj/                       # [成员B专属] AI 语义点歌台(大模型上下文分析+0%–100%匹配排序+一句话理由)
│   │   ├── align-lab/                   # [成员A专属] 自动对轴实验室(侧边栏独立入口：本地音频与歌词自动对齐模型联调/智能校准、时间轴对比及一键写回曲库)
│   │   ├── library/                     # [成员B专属] 曲库总览与多维检索(列表/卡片/聚合形态自定)、本地导入与同名LRC匹配
│   │   ├── lyrics/                      # [成员B专属] LyricsModal.tsx(纯前端歌词校对与导出.lrc，单轨联动严禁新建<audio>)
│   │   └── stats/                       # [成员B专属] 曲库数据统计看板(只读消费songs，图表与指标形式自由设计)
│   └── tests/unit/                      # [成员A专属] Vitest 单元测试 (lrc.test.ts, store.test.ts 含 playMode 用例)
├── tests/e2e/                           # [成员B专属] Playwright 端到端自动化脚本
├── PROJECT_PLAN.md                      # 本规划与分工书
├── ui-preview.html                      # 正式定稿视觉原型（v3真毛玻璃客户端设计稿；对应口头约定之 ui-preview_2.html 最新版）
└── vercel.json                          # [成员A专属] Vercel SPA 路由重写配置
```

#### 共享契约锁定清单（成员 B 只读消费，严禁自行修改 `music.ts` / `useMusicStore.ts` / `index.css`）

- **`Song` 与播放模式类型约定：**
  - `Song.isLocalBlob?: boolean`（本地 `URL.createObjectURL` 导入时置为 `true`；`useMusicStore` 的 `persist` 序列化及重启恢复时自动过滤，防止刷新后产生无效 `blob:` 坏轨）。
  - `Song.alignedLrcRaw?: string`（可选字段：仅预留给成员 A 负责的模块 5 `align-lab` 存放自动对齐模型校准歌词，与成员 B 的 `LyricsModal` 无关）。
  - `Song.durationSec: number`（本地导入时由成员 B 自行选择时长解析方式写入 `durationSec`，未知或失败兜底为 `0` 并展示 `--:--`）。
  - `PlayMode = 'sequence' | 'single' | 'shuffle'`（列表循环 / 单曲循环 / 随机播放）。
- **跨模块单轨播控协议（严禁双 `<audio>` 冲突）：**
  - 全站严格保持**单一全局 `<audio>` 实例**（由成员 A 在 `GlobalPlayer.tsx` 中维护），**成员 B 严禁在 `LyricsModal` 或其他组件内新建独立 `<audio>` 元素**。
  - 成员 A 在 `useMusicStore` 中向成员 B 暴露标准播控 Actions：**`play()`**、**`pause()`**、**`seek(timeInSeconds)`**、**`loadTrackPaused(song)`**（加载目标曲目并置于暂停就绪态），以及毫秒级只读状态 **`currentTime`**、**`isPlaying`**、**`currentSong`**。
  - **弹窗打开防冲突流转：** `LyricsModal` 打开时在初始化 `useEffect` 中自动检测——若当前全局正在播放其他曲目（`currentSong?.id !== targetSong.id`），自动调用 `pause()` 暂停当前播放并调用 `loadTrackPaused(targetSong)`；弹窗内点击播控或点击歌词行试听时，直接调用全局 `play()` / `pause()` / `seek(timeInSeconds)` 进行单轨联动。
- **`useMusicStore.ts` 暴露给成员 B 的完整接口：**
  - 曲库与导入：`songs`、`addImportedSongs(songs: Song[])`
  - 导航、快捷歌单与弹窗控制：`activeTab`、`setActiveTab(tab)`、`activeShortcutId`、`statusFilter`、`applyPlaylistShortcut(id)`、`lyricsModalSongId`、`openLyricsModal(songId)`、`closeLyricsModal()`
  - 检索与筛选状态：`searchQuery`、`searchMode`、`selectedLanguages`、`selectedMoods`、`setSearchQuery`、`setSearchMode`、`toggleLanguageFilter`、`toggleMoodFilter`、`resetFilters`
  - 单轨播控与模式：`currentSongId`、`currentSong`、`isPlaying`、`currentTime`、`playMode`、`cyclePlayMode()`、`setPlayMode(mode)`、`play()`、`pause()`、`seek(timeInSeconds)`、`loadTrackPaused(song)`、`playSong`、`playQueue`、`addToQueue`、`addManyToQueue`、`setCurrentTime`
  - 歌词复核与全局提示：`updateSongLyrics`、`shiftSongLyricsOffset`、**`showToast(type, message)`**（全局 Toast 统一收口方法，对应初始骨架中的 `pushToast` 升级命名，成员 B 所有提示统一调用此方法）
  - 换肤与氛围：`theme`、`stylePreset`、`toggleTheme()`、`setStylePreset(preset)`（通过 CSS 变量 `--accent` / `--aura-1/2/3` 驱动全站换肤）

### 5.2 成员职责、跨模块工程任务与互审边界

| 成员               | 负责业务模块（专属目录）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 跨模块工程任务（满足 Slide 7 要求）                                                                                                                                                                                                                                                                                                                                                                                        | 负责审查（Code Review）的范围                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **成员 A（我）**   | 1. **核心状态、换肤与真实测试曲库底座**（`src/store/useMusicStore.ts`、`src/utils/lrc.ts` 统一封装 `parseLrc`/`findActiveLrcIndex` 等共享纯函数；第 0 天冻结 `src/index.css`；**将预置曲库升级为 15–20 首真实轻量化 MP3 样本**，涵盖多语种、多情绪、男女对唱，并内置 1–2 首翻唱曲目的原始偏移 LRC 与校准后歌词 `alignedLrcRaw` 及 1 首坏轨演示）<br>2. **全局壳层与换肤控制台**（`src/components/Sidebar.tsx` + `ToastContainer.tsx`：主导航、**创建的歌单快捷分组联动 `activeTab` 与 `filters`**、通过 `--accent`/`--aura-1/2/3` 驱动**深浅切换与随歌流转/多色氛围主题**、全局 `showToast` 统一收口）<br>3. **单一全局 `<audio>` 播放器与全屏浮层**（`src/modules/player/GlobalPlayer.tsx` + `NowPlayingOverlay.tsx`：**维护全站唯一 `<audio>` 实例并向 Store 暴露 `play()`/`pause()`/`seek(timeInSeconds)`/`loadTrackPaused(song)` 及只读 `currentTime`/`isPlaying`/`currentSong`**；播放/切歌、`playMode` 切换、拖动锁、音量、队列抽屉、CSS 律动条、坏轨自动跳过；**点击封面展开页面全屏沉浸式浮层**，复用 `lrc.ts` 渲染“大字居中沉浸式观赏歌词”，不切路由保活音频，左大封面/进度/音量 + 右居中滚动歌词点击 seek，顶部收起按钮 + `Esc` 退出）<br>4. **自动对轴实验室（核心实现模块）**（`src/modules/align-lab/`：作为左侧边栏独立导航入口，负责本地音频与歌词自动对齐模型联调/智能校准、校准前后时间轴对比展示，以及一键写回曲库 `updateSongLyrics`，与成员 B 弹窗完全解耦）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 1. **统一状态、契约、样式与入口冻结**：冻结 `music.ts`（含 `isLocalBlob`/`alignedLrcRaw`/`PlayMode`）、`useMusicStore.ts`（含单轨播控 `play`/`pause`/`seek`/`loadTrackPaused`）、`index.css`，并在 `App.tsx` 一次性预挂载双方全模块占位。<br>2. **Vitest 单元测试设施**：编写 `lrc.ts`、坏轨保护与 **`playMode` 三种播放模式**等核心单测。<br>3. **构建与在线部署**：配置 `vercel.json`，完成生产构建验证与线上 URL 发布。 | 审查成员 B 的：<br>- `library`/`ai-dj`/`lyrics`/`stats` 是否正确消费 Store 契约（禁止绕过 Store 直接写 `localStorage` 或修改 `useMusicStore.ts`）<br>- **`ai-dj`（`musicApi.ts` / `aiMatcher.ts`）的兼容 OpenAI 接口消费、空输入拦截及无 Key/超时/异常时的本地规则降级提示是否清晰且不白屏**<br>- **`LyricsModal.tsx` 中严禁新建 `<audio>` 元素，且正确执行 `useEffect` `pause()` + `loadTrackPaused(song)` 防冲突播控协议**<br>- **是否严格复用 `src/index.css` 与 `ui-preview.html`（`ui-preview_2.html`）的深色玻璃拟态 CSS 变量与卡片规范，未引入外部 UI 组件库或覆盖全局背景样式**，且所有提示均走 `showToast`<br>- Playwright E2E 用例断言是否覆盖异常路径 |
| **成员 B（队友）** | **【硬约束 · 必须对齐的接口与规范】**<br>1. **曲库总览（`src/modules/library/`）**：消费并响应 Store 筛选与快捷歌单状态；支持严格/模糊搜索、入队与空状态重置；支持本地音频导入并标记 `isLocalBlob: true`、解析 `durationSec`（未知兜底 `--:--`）及同名 `.lrc` 匹配，调用 `addImportedSongs` 入库。<br>2. **场景化 AI 语义点歌台（`src/modules/ai-dj/` + `src/services/musicApi.ts` + `src/utils/aiMatcher.ts`）**：负责兼容 OpenAI 格式的真实大模型 API 语义分析与匹配度排序，发送曲库「歌名/歌手/标签/完整歌词」作为上下文，支持多维模糊描述推理，按 **0%–100% 匹配度**从高到低返回推荐列表及一句话匹配理由并支持一键推入播放器；未配置 Key、请求超时或网络异常时自动静默降级至本地 `aiMatcher.ts` 规则匹配引擎，空输入与零命中做好 Toast 提示与兜底。<br>3. **纯前端歌词工作台（`src/modules/lyrics/LyricsModal.tsx`）**：**算法共享 + 视图隔离 + 纯前端人工校对**，复用 `src/utils/lrc.ts`，**不涉及模型推理或后端通信，严禁新建 `<audio>`**；打开时 `useEffect` 检测并调用 `pause()` + `loadTrackPaused(song)`；播控联动全局 `play()`/`pause()`/`seek(timeInSeconds)` 与只读 `currentTime`/`isPlaying`/`currentSong`；保存时校验格式（负值钳制 `00:00.00`）并调用 `updateSongLyrics(songId, newRawLrc)` 同步全局，支持导出 `.lrc`。<br>4. **统计看板（`src/modules/stats/`）**：只读消费 Store 中的 `songs`（`playCount`、语种、情绪、`lyricsStatus` 等）。<br>5. **视觉与提示红线**：严格复用 `src/index.css` 与 `ui-preview.html`（`ui-preview_2.html`）的深色玻璃拟态语义类（`.glass-panel`/`.glass-modal`/`.accent-*`），**禁止引入外部 UI 组件库或覆盖全局背景**；提示统一调用 `showToast`，页面底部预留安全间距不被播放器遮挡。<br><br>**【自由发挥区 · 成员 B 自主设计】**<br>- **曲库页**：展示形态（列表 / 卡片 / 分组聚合视图）、头图区版式及本地时长解析实现方式自由发挥。<br>- **歌词弹窗**：弹窗内部排版、时间微调步长/快捷打点交互（如自定义快捷按钮、键盘微调、单句循环等）及标准 `.lrc` 导出格式细节自由发挥。<br>- **统计页**：统计维度、可视化图表样式与趣味指标展示自由创意设计。 | 1. **代码规范与静态检查治理**：维护 ESLint / Prettier 规则，主导全仓 `lint` & `format:check` 清零与规范留痕。<br>2. **Playwright 自动化脚本测试**：编写覆盖核心流程 A/B 与异常恢复的 E2E 端到端测试脚本。<br>3. **团队项目文档汇总**：按 8 章节模板汇总团队文档与双方 ACU/ADR 证据。                                                                                                                                       | 审查成员 A 的：<br>- `Sidebar`/`player`/`align-lab` 的响应式适配与深浅毛玻璃对比度一致性<br>- 播放器边界状态（拖动不回弹、坏轨不死循环、`playMode` 切换、全屏浮层不中断音频、单轨播控同步）<br>- **`align-lab` 自动对轴实验室的模型校准交互、校准前后时间轴对比展示及一键写回曲库（`updateSongLyrics`）状态联动是否正常**                                                                                                                                                                                                                                                                                                                                        |

### 5.3 Git 协作与防冲突工作流

1. **契约先行：** 项目骨架阶段已将 `src/types/music.ts`、`src/store/useMusicStore.ts`、`src/data/mockSongs.ts` 与 `src/utils/lrc.ts` 算法签名定稿；开发期如需新增字段，必须由双方确认后由成员 A 统一提交到 `main`，成员 B `git pull --rebase` 后继续。
2. **`App.tsx` 预挂载锁定铁律：** 第 0 天初始化骨架时，由成员 A 在 `src/App.tsx` 中一次性预挂载好双方所有模块的组件入口（`Sidebar`、`LibraryView`、`AiDjPanel`、`StatsDashboard`、`GlobalPlayer`、`NowPlayingOverlay`、`LyricsModal`、`ToastContainer`）；后续开发期双方**仅在各自专属文件夹内迭代，严禁修改 `src/App.tsx`**，从根源上消灭入口文件合并冲突。
3. **`src/index.css` 全局样式冻结与 UI 防走样铁律：** 第 0 天由成员 A 一次性将最新视觉原型中的毛玻璃材质类（`.glass-sidebar`、`.glass-panel`、`.glass-player`、`.glass-modal`）、动态主题类（`.accent-btn`、`.accent-text`、`.accent-soft-bg`）及声波动画（`.eq-1/2/3`）迁移写入 `src/index.css` 并冻结；后续开发期**禁止双方修改 `src/index.css`**。成员 B 开发曲库页、歌词弹窗与统计页时，**必须严格复用全局样式变量与原型卡片规范，禁止自行引入外部 UI 组件库（如 AntD/MUI/Shadcn 重置样式）或覆盖全局背景样式**，保证合并后视觉高度统一。
4. **分支隔离：** 成员 A 使用 `feat/a-player`、`feat/a-align-lab`、`test/a-unit`；成员 B 使用 `feat/b-library`、`feat/b-ai-dj`、`feat/b-lyrics`、`feat/b-stats`、`test/b-e2e`。
5. **互审合并：** 每个模块完成后发起 PR / 互审，跑通 `npm run typecheck && npm run lint && npm run test` 后再合并。

---

## 六、过程留痕清单（ACU / ADR / 团队文档映射）

> 对照 PPT Slide 10–13：**AI 调用次数与代码量不计分，真实问题中的「判断依据」与「测试验证」才是评分核心。**

### 6.1 ACU（AI 协作记录）标准写法与推荐埋点

每条 ACU 必须包含四要素（记录于 [`docs/acu-log.md`](./docs/acu-log.md)）：

1. **任务与情境**（在做什么，卡在哪个具体问题）
2. **AI 的参与**（给出了什么方案或关键代码）
3. **我的判断**（哪里合理、哪里有隐患，判断依据是什么）
4. **结果与验证**（最终如何修改，用哪条单测/E2E/截图验证通过）

**建议双方在开发过程中重点留痕的 5 个 ACU：**

- `[成员A · ACU-01]` 进度条拖动与 `<audio> timeupdate` 冲突：AI 初版直接受控 `value={currentTime}` 导致拖拽回弹 → 我判断需引入 `isDragging` 局部锁定态，松手再 seek → 用浏览器手动拖拽 + 组件测试验证。
- `[成员A · ACU-02]` 坏轨自动跳过导致全坏队列无限递归风险：AI 初版在 `onError` 直接调用 `nextSong()` → 我判断需维护 `failedIds` 循环保护集合 → 在 `store.test.ts` 中补全“全部歌曲损坏时停止跳过”单测验证。
- `[成员B · ACU-03]` AI 智能点歌台大模型调用稳定性取舍：判断纯前端直连外部大模型存在密钥暴露与断网答辩翻车风险 → 设计“配置 `VITE_AI_API_URL` 走接口，否则自动降级至本地权重匹配引擎”的双模式策略。
- `[成员B · ACU-04]` LRC 时间轴 `-0.5s` 偏移负时间戳与空行解析边界：发现 AI 生成的偏移函数可能产生 `[-00:00.20]` 非法标签 → 审阅后增加 `Math.max(0, sec)` 下限钳制与非法行校验，并用 `lrc.test.ts` 验证。
- `[成员B · ACU-05]` 严格匹配 vs 模糊包含搜索边界：发现英文/中文混合检索时 AI 默认只做了 `includes` → 补充大小写归一化、空白 Trim 及严格词元匹配分支，并用 Playwright 脚本验证无结果空状态与一键重置。

### 6.2 ADR（技术架构决策记录）推荐埋点

存放于 `docs/adr/`，每份写清**背景、备选方案、比较依据、最终决定**：

- `ADR-001`：技术栈选型（React 18 + TypeScript + Zustand vs Vue 3 + Pinia）— 已初始化示例
- `ADR-002`：真实曲库测试样本策略（15–20 首轻量化 MP3 + 翻唱偏移/校准对比 LRC + 1 首坏轨演示 vs 第三方外链 MP3）
- `ADR-003`：AI 点歌台 OpenAI 兼容大模型语义匹配与本地规则降级策略设计
- `ADR-004`：基于文件目录物理隔离与契约锁定的 2 人并行协作模式

### 6.3 项目文档（8 章节）与个人报告准备提示

- **团队文档（1 份，成员 B 主导统稿，A 补充模块与单测章节）**：① 概述与需求 → ② 架构与数据流（直接复用本文 Mermaid 图）→ ③ 实现与工程实践 → ④ 协作与规范检查截图 → ⑤ 两类测试结果截图 → ⑥ 精选 ACU 与 ADR → ⑦ 总结反思 → ⑧ 附录（仓库与 Vercel 在线 URL）。
- **个人报告（2 份，独立撰写）**：只展开自己负责的模块、自己独立做的 AI 判断案例（ACU）、自己主导的测试与缺陷修复，切勿整段复制团队文档。

---

## 七、UI 视觉与桌面音乐客户端设计规范（正式定稿版）

为彻底消除“商务后台卡片网格感”，后续 React 组件开发须严格遵循已正式定稿的最新真毛玻璃桌面音乐客户端原型（工作区现存 [`ui-preview.html`](./ui-preview.html)，即整合了真毛玻璃与动态换肤的最新设计稿，对应此前口头约定之 `ui-preview_2.html`）：

1. **三段式客户端空间布局与真毛玻璃实现规范（由成员 A 冻结样式与壳层）：**
   - **底层动态氛围光斑画布 + 真实毛玻璃：** 底层放置带 `--aura-1/2/3` 径向光晕的模糊层，上层侧边栏（`w-[228px]`）、内容面板与悬浮播放器统一使用半透明 RGBA + `backdrop-filter: blur(26px~36px) saturate(190%)` + 1px 高光边框，确保能真实折射透出底层色彩与滚动曲目。
   - **全局样式冻结、语义类与防走样铁律：** 成员 A 已于第 0 天将 `.glass-sidebar`、`.glass-panel`、`.glass-player`、`.glass-modal`、`.accent-btn`、`.accent-text`、`.accent-soft-bg` 与 `.eq-1/2/3` 写入 `src/index.css` 并冻结；成员 B 在开发曲库页、歌词工作台弹窗与统计页时**必须严格复用 `src/index.css` 与原型稿（[`ui-preview.html`](./ui-preview.html) / `ui-preview_2.html`）定义的深色玻璃拟态 CSS 变量与卡片规范，严禁写死固定主题色、严禁自行引入外部 UI 组件库或覆盖全局背景样式**，保证合并后视觉高度统一。
   - **侧边栏快捷歌单与换肤控制台：** 左侧边栏的“创建的歌单（快捷筛选分组）”与“外观与氛围控制台”均由成员 A 在 `Sidebar.tsx` + `useMusicStore.ts` 中维护；点击歌单快捷分组时自动将 `activeTab` 切至 `'library'` 并更新 Store 中的 `filters`，成员 B 的 `LibraryView` 自动响应即可。
   - **安全滚动内边距与 Tailwind v3 避坑：** 主内容区底部固定预留 **`pb-32`（128px）安全内边距**；严禁手写非 5 倍数的透明度后缀（如 `/88`、`/12`、`/2`），否则 Tailwind v3 编译期会静默丢弃样式导致深色模式失效。
   - **底部悬浮毛玻璃播放器（`h-[80px]`，悬浮留边）：** 左侧显示封面、歌名、歌手与播放态声波条（**点击封面缩略图平滑展开页面全屏沉浸式双栏播放浮层**，左侧大封面/进度/音量 + 右侧居中大字滚动歌词点击跳转，顶部收起按钮 + `Esc` 退出，不切路由保活音频）；中间为上一首 / 大圆形播放暂停键 / 下一首 + **播放模式切换（列表循环/单曲循环/随机）** + **分层 4px 细轨道进度条**（带 `isDragging` 拖动锁，禁止直接给 16px `<input>` 涂背景色）；右侧为“词”弹窗入口、细轨音量条与队列抽屉按钮。
2. **成员 B 模块规范：硬约束与自由发挥边界（`library`、`ai-dj`、`lyrics`、`stats`）：**
   - **硬约束（必须对齐）：**
     - 严格复用 `src/index.css` 语义类（`.glass-panel`、`.glass-modal`、`.accent-btn`、`.accent-text`、`.accent-soft-bg`）与深色玻璃拟态 CSS 变量，**禁止引入外部 UI 组件库或覆盖全局背景样式**；提示统一调用 `showToast`，主内容底部预留安全间距（`pb-32`）不被播放器遮挡。
     - `library` 必须消费并响应 Store 筛选与快捷歌单状态，支持本地音频导入标记 `isLocalBlob: true` 与 `durationSec`（未知兜底 `--:--`）。
     - `ai-dj`（含 `services/musicApi.ts`、`utils/aiMatcher.ts`）外框与卡片复用 `.glass-panel` / `.accent-*` 语义类，实现兼容 OpenAI 格式大模型上下文语义推理与 0%–100% 匹配度排序；未配置 Key、超时或接口异常时静默降级至本地规则引擎，空输入拦截并调用 `showToast('warning', ...)`。
     - `lyrics`（`LyricsModal.tsx`）外框使用 `.glass-modal`，**严禁新建 `<audio>` 实例**，严格遵循 `useEffect` `pause()` + `loadTrackPaused(song)` + `play()`/`pause()`/`seek()` 单轨协议，保存时校验并调用 `updateSongLyrics` 且支持导出 `.lrc`。
     - `stats` 只读消费 Store 中的 `songs` 元数据（`playCount`、语种、情绪、`lyricsStatus` 等），外框复用 `.glass-panel`。
   - **自由发挥区（设计权完全交还成员 B）：**
     - **曲库页（`library`）：** 展示形态（紧致列表 / 卡片 / 分组聚合视图）、头图布局及本地音频时长解析实现方式，均由成员 B 自主设计发挥。
     - **歌词工作台（`lyrics`）：** 弹窗内部区域排版、时间微调步长/快捷打点交互（如自定义微调步长、键盘微调、单句循环等）及标准 `.lrc` 导出格式细节，均由成员 B 自由设计实现。
     - **统计看板（`stats`）：** 统计维度、可视化图表样式与趣味指标展示，均由成员 B 自主创意设计。
3. **壳组件与核心模块入口说明（含 `align-lab`）：**
   - 第 0 天已由 **成员 A** 完成 `Sidebar.tsx`、`ToastContainer.tsx` 与 `App.tsx` 的预挂载定稿；“自动对轴实验室（`align-lab`）”已正式升级为**成员 A 负责的核心实现模块**并挂载在左侧边栏独立导航入口（负责本地音频与歌词自动对齐模型联调/智能校准、校准前后时间轴对比展示及一键写回曲库 `updateSongLyrics`），双方按本施工规范在各自专属目录并行填充功能即可。

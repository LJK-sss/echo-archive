# `src/` 核心文件地图（FILE_MAP）

以下列出 `src/` 目录下全部核心源码文件（共 30 个，不含 `src/tests/` 测试文件与 `src/vite-env.d.ts`），按职责分组并用一句话说明各自负责的界面或功能：

## 入口与全局框架

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/main.tsx` | React 应用启动入口，负责将根组件 `App` 与全局样式挂载到页面 `#root` 节点。 |
| `src/App.tsx` | 应用主框架，负责主题与氛围光斑动态切换、主内容区视图路由，以及全局播放器、全屏浮层、歌词弹窗和提示容器的挂载。 |
| `src/index.css` | 全局样式与 Tailwind 入口，定义明暗主题 CSS 变量、动态氛围光斑与毛玻璃面板材质样式。 |

## 通用组件

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/components/Sidebar.tsx` | 响应式左侧导航栏，负责切换一级功能模块、应用快捷歌单筛选以及切换明暗主题和氛围配色预设。 |
| `src/components/ToastContainer.tsx` | 右上角全局消息提示容器，负责展示并自动/手动关闭 `info` / `success` / `warning` / `error` 通知。 |

## 状态、数据、类型与服务

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/store/useMusicStore.ts` | 基于 Zustand 的全局持久化状态中心，统一管理曲库、播放队列、播放控制、多维筛选、弹窗状态和全局提示。 |
| `src/types/music.ts` | 核心 TypeScript 类型定义文件，声明歌曲实体、LRC 歌词行、AI 点歌意图、筛选条件及全局 Store 接口契约。 |
| `src/data/mockSongs.ts` | 内置演示曲库与静态配置数据，提供初始歌曲列表（含音频、LRC 歌词与氛围配色）、快捷歌单及主题预设。 |
| `src/services/musicApi.ts` | 异步服务抽象层，封装曲库获取、支持远端接口与本地降级的 AI 智能点歌请求以及歌词保存确认接口。 |

## 本地曲库模块（`modules/library`）

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/modules/library/LibraryView.tsx` | 本地曲库主界面，提供音频与同名 LRC 批量导入、模糊/严格搜索、多维标签（语种/心情/复核状态）筛选及播放入队操作。 |
| `src/modules/library/importSongs.ts` | 本地曲目导入逻辑，负责解析用户上传的音频与同名 `.lrc` 文件、解码音频时长并生成会话内歌曲对象。 |

## 全局播放器体系（`modules/player`）

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/modules/player/GlobalPlayer.tsx` | 底部全局常驻播放栏，托管全局唯一 `<audio>` 实例并处理播放/暂停、切歌、进度与音量控制、单行歌词同步及错误自动跳过。 |
| `src/modules/player/NowPlayingOverlay.tsx` | 全屏沉浸式播放浮层，展示当前曲目信息、同步滚动歌词、完整播控栏并支持 `Esc` / `Space` 快捷键交互。 |
| `src/modules/player/PlayQueueDrawer.tsx` | 悬浮播放队列抽屉，支持查看队列曲目、点击切歌、移出单曲、清空队列及一键重装演示曲目。 |
| `src/modules/player/PlayerSliders.tsx` | 播放器通用滑块组件，提供分层细轨道播放进度条 `ProgressBar` 与音量调节控件 `VolumeControl`。 |
| `src/modules/player/playerShared.ts` | 播放器共享运行时与自定义 Hook，协调进度条拖动防回弹锁、同步 `<audio>` 真实时长及播放模式元信息。 |

## 歌词工作台与扩展功能模块

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/modules/lyrics/LyricsModal.tsx` | 歌词校对与编辑工作台弹窗，支持 LRC 文本编辑、格式校验、整体/单行时间轴偏移、点击试听及导出 `.lrc` 文件。 |
| `src/modules/stats/StatsDashboard.tsx` | 曲库数据统计面板，汇总展示归档总曲目、歌词复核进度、累计播放次数、播放量前五榜单及语种分布。 |
| `src/modules/ai-dj/AiDjPanel.tsx` | 发现 / AI 场景点歌视图面板（当前为模块占位界面，预留自然语言场景点歌与一键推入队列功能入口）。 |

## 自动对轴实验室模块（`modules/align-lab`）

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/modules/align-lab/AlignLabPanel.tsx` | 自动对轴主工作台容器，负责选歌、本地音频与歌词自动配对导入、AI 自动对轴任务流控制、整体平移及写回曲库。 |
| `src/modules/align-lab/AiAlignControlPanel.tsx` | AI 自动对轴参数与状态面板，提供服务地址配置、分离策略/模型预设/语种/前奏偏移、TXT/LRC 模式切换、6 阶段进度条与体检异常快捷跳转。 |
| `src/modules/align-lab/alignApi.ts` | 对轴后端 HTTP 客户端，封装 `/health` 检测、任务提交、状态轮询、真取消请求及人声流地址拼接。 |
| `src/modules/align-lab/MultiTrackCanvas.tsx` | 多轨横向滚动与缩放时间轴组件，负责组织对轴前后双歌词对比轨、原曲/干声 A/B 试听、拖拽吸附与缩放平移交互。 |
| `src/modules/align-lab/canvas/drawTracks.ts` | 时间轴纯 Canvas 2D 绘制模块，导出轨道高度常量以及时间尺刻度、原曲 25ms RMS 响度包络与纯人声叠加层的绘制函数。 |
| `src/modules/align-lab/canvas/usePlaybackSync.ts` | 时间轴播放同步与平滑滚屏自定义 Hook，封装 60fps 播放头插值循环、可见时间窗更新与缓动滚屏控制。 |
| `src/modules/align-lab/LrcPreviewPanel.tsx` | 实时标准 LRC 预览面板，负责同步高亮当前播放句并支持点击任意预览行立即跳转试听。 |
| `src/modules/align-lab/alignEngine.ts` | 对轴纯逻辑与工具引擎入口，汇总导出 LRC 解析建块、响度波谷与吸附计算、异常诊断及本地素材解析能力。 |
| `src/modules/align-lab/engine/audioRms.ts` | 音频响度分析纯函数模块，负责 25ms RMS 提取、对比度归一化、兜底包络生成、能量波谷检测与吸附点计算。 |
| `src/modules/align-lab/engine/alignResultUtils.ts` | 对轴文本与结果转换工具，负责 LRC 时间戳剥离/校验、演职员表识别、对轴结果映射为时间块及前后偏移统计。 |
| `src/modules/align-lab/types.ts` | 对轴工作台 TypeScript 类型契约，集中定义 `ParsedSourceLine`、`TimelineBlock`、`DragState` 与可扩展响度轨道数据接口。 |

## 工具库（`utils`）

| 文件路径 | 负责的界面 / 功能 |
| --- | --- |
| `src/utils/lrc.ts` | LRC 歌词核心工具库，提供时间戳格式化、歌词解析与序列化、整体/单行时间轴微调、当前高亮行定位及格式校验。 |
| `src/utils/aiMatcher.ts` | 本地 AI 点歌意图解析与匹配引擎，内置场景预设并从自然语言中提取语种、心情与关键词以匹配推荐曲目。 |

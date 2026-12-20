# EchoArchive 接手指南｜成员 B

更新于 2026-12-18。当前分支 integration/review-alignment，已基于真实 38aa340 重建。下文 12 月 16 日快照说明仅供追溯，不再执行历史重建。以末尾的审查记录为准。先读本页和 [执行清单](NEXT.md)，再看具体代码。后续每轮在本页末尾追加日期、分支、改动、真实验证、未通过项和下一步。不要只依赖聊天记忆。

## 先认清项目

双人 Web 期末大作业，目标是能演示、能解释、可作为 AI 产品经理作品的个人本地音乐归档产品。用户是 B，GitHub 账号 haoyou1895-tech，偏产品、交互、AI 决策与验证。A 是 LJK-sss，仓库 [LJK-sss/echo-archive](https://github.com/LJK-sss/echo-archive)。用户不熟 Git，向他说明点击哪里、实际状态、风险和下一步，能在授权内做的直接做。节省额度，每次只读相关模块。

- A 的重点是全局播放器、队列、全屏歌词、自动对轴、独立 GPU 服务和现有部署。B 主要做曲库、导入归档、歌单、歌词校对、统计、智能建议、偏好学习、场景点歌与体验规范。边界以实际提交和双方确认为准，别将整组成果写成 B 独立实现。
- React 18 + TypeScript + Vite + Zustand + Tailwind + Lucide。单浏览器本地优先。当前不做多用户、账号同步或协同过滤。不要让用户为训练标上千首，也不要求他补完剩下的测试集。
- 仓库上一级才是课程工作区。查阅 ../docs/课程要求/大作业要求摘要.md 和 ../Web编程期末大作业说明.pptx。老师要求优先。仓库内读 AGENTS.md、FILE_MAP.md、PROJECT_PLAN.md、docs/member-b-handoff.md、docs/adr/。早期计划里把密钥放前端或传全库歌词的描述已经过时。ui-preview.html 是设计参考。
- 课程题目Ⅰ。现场答辩 55、团队文档 15、个人报告 30。至少 3 个共享数据模块、2 条真实完整流程，每人一个业务模块和一项跨模块工程任务。单测和脚本测试都要留证。团队文档首页写仓库和实际在线地址，按摘要八节补全。3–5 条真实 ACU 说明卡点、AI 建议、人的选择、验证及证据，关键决策写 ADR。个人报告本人反思，禁止杜撰。

## 当前代码的准确位置

工作区根目录下 echo-archive 才是 Git 根目录。先执行以下只读检查。

```powershell
git status -sb
git remote -v
git log --graph --oneline --decorate -10
git diff --stat
git diff --cached --stat
```

**当前工作分支为 `integration/review-alignment`**（2026-12-16 晚恢复网络后按 NEXT 第 1 步重建，基于真实 `origin/main` 38aa340，已解除 upstream 追踪防止误推到 main）。旧分支 `integration/local-align-feedback` 与 `snapshot/main-b6fb207` 仅作保留，不再使用。

历史说明：B 原分支 integration/playlist-preview 基线 1ea6eab，B 本地功能检查点 b2f7920。2026-12-16 白天曾因 Git 直连失败，用 GitHub 连接器核对 36 个 blob 基于 1ea6eab 生成本地快照 99843d5 并三方合并为 48abde1。晚间 `git fetch origin` 恢复，远端 main 已到 38aa340（在 b6fb207 上再加一个 Colab cloudflared 提交），遂在真实 main 上新建分支、只 cherry-pick B 与交接提交（b2f7920、a4d8bc4、4b7611e），不再包含 99843d5 与 48abde1，快照不再出现在历史中。

**注意** 未推送、未开新 PR、未合并远端 main、未重新部署。未经用户明确要求，不向搭档发消息，不推送，不动生产。`snapshot/main-b6fb207` 不要当作 B 的贡献或发布来源。

## 从零启动与验证

Windows PowerShell。若在课程根目录，先 Set-Location echo-archive。已有依赖可直接用，缺失时 npm.cmd ci。当前环境使用 Node 24。固定同一浏览器、同一地址和端口，已有服务先检查，避免多开。

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5180 --strictPort
```

访问 http://127.0.0.1:5180/ 。首次启动请保留进程。localhost、5173、线上域名、隐身窗口是分开的存储。不要让用户清站点数据排错。脚本测试必须独立上下文，禁止用个人浏览器测试删除或迁移。

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build -- --outDir dist/merged-preview
npm.cmd run format:check
npx.cmd playwright test --reporter=line --workers=2
```

仓库 playwright.config.ts 默认自启 5173，使用 Playwright Chromium。可用本机 Chrome 和已启动的 5180 做独立测试，本机 dist/preview.config.ts 是未跟踪的辅助文件，可能被普通 build 清掉。若存在可执行 npx.cmd playwright test --config dist/preview.config.ts --reporter=line --workers=2。性能、听后测试动态导入 Vite 源模块，需要 dev 服务。不要把格式检查失败误报为通过，也不要整仓重排 A 的文件。

## 模块和数据约定

| 路径                                                                   | 约定与排查入口                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/main.tsx、App.tsx                                                  | 等持久化恢复再恢复音频，启动本地分析，按 activeTab 渲染。对轴页 align-lab                                                                                                                                             |
| src/store/useMusicStore.ts、types/music.ts                             | 曲目、队列、歌单、当前播放、复核、歌词共享。改 songs 后确保 currentSong 按 ID 同步。播放单曲不改队列                                                                                                                  |
| src/services/archiveStorage.ts                                         | echo-library-v1 的 data 存索引与增量记录。旧 localStorage 首次迁移后留旧快照，旧值不会持续同步。勿用旧快照直接覆盖新数据                                                                                              |
| src/utils/archivedAudio.ts、audioTags.ts                               | echo-archive-audio 的 tracks 存音频、封面、tags:1 和 features:1 缓存。文件导入生成唯一 ID，刷新重新创建 blob URL。移除只清网页副本和关联，不删电脑源文件                                                              |
| src/modules/library                                                    | LibraryView、WindowList、LibraryDrawer、TrackDetails、CoverPicker、importSongs、MoodReview、Organizer。超过 80 行用窗口渲染，CSS 行高和 TS 保持同步。全选和批量以筛选全集为准                                         |
| src/modules/player、lyrics                                             | GlobalPlayer 是全局主播放时钟，系统媒体暂停与图标同步。试听和人声预览须协调主播放。歌词保存留在弹窗、保留光标、有成功与失败反馈，可补导 LRC 和导出                                                                    |
| src/modules/align-lab                                                  | AlignLabPanel 管状态，AiAlignControlPanel 管参数，alignApi 管接口和取消，alignEngine 管轨道转换，MultiTrackCanvas 拖拽试听，LrcPreviewPanel 预览。handleWriteBack → updateSongLyrics → lrcRaw。不要只写 alignedLrcRaw |
| src/services/mood.ts、audio.worker.ts、utils/mood.ts                   | 音频解码串行，特征计算用 Worker，按歌曲缓存。歌词变化重新评分。BPM、能量和过零率均为粗略特征，不承担专业流派或人声识别                                                                                                |
| services/organize.ts、learning.ts、utils/recording.ts（均在 src 下）   | 批量任务、弱监督对照、逻辑回归、目录匹配。暂停会等在途任务结束。新批次会丢掉上批可撤销记录，先导出                                                                                                                    |
| modules/player/ListeningFeedback.tsx、modules/stats/LearningReport.tsx | 真实播放区间达 50% 提醒。每标签页会话最多 3 次，间隔 5 分钟，同曲冷却 7 天。45 秒后收起。跳过无负反馈。统计页可分别关闭提醒和学习                                                                                     |
| utils/retrieve.ts、aiMatcher.ts、modules/ai-dj                         | 输入意图、硬筛选、稀疏特征重叠与相似度、最多 10 个候选。线上模型只排序并解释候选。没有向量数据库和通用语义嵌入。固定推荐词已删除                                                                                      |

## 对轴和云端是两套独立服务

A 的 [Vercel 部署记录](https://vercel.com/ljk-hjh/echo-archive/GP4rg7jtR47iSajuxqdUacAqtxh7) 在 GitHub 状态为 success，仅对应远端 main。管理链接不作答辩 URL。正式前端地址、GPU 地址、B 的云端接口是否上线仍需分别验证。

- A 的后端看 align-backend/README.md、COLAB_DEPLOY.md、docs/adr/ADR-002-align-backend-decoupling.md。README 的盘符、用户目录和模型缓存属于 A 电脑，本机未找到对应虚拟环境。不要盲装 CUDA 或运行陌生 notebook。配置 VITE_ALIGN_API_URL 或对轴页输入地址并保存检测，浏览器键 echoarchive.alignApiUrl。默认 http://127.0.0.1:8765。GET /health，POST /api/align/jobs，GET 同路径加 /{id}，POST 加 /{id}/cancel。TIFA、LRC 锚点、Whisper 锚点分别验证。远程对轴可能传整首音频和歌词，确认授权与服务身份，不能套用情绪接口的隐私说明。公网服务先查鉴权、上传限制、清理、CORS 和 HTTPS，当前服务有通配来源设置。
- B 的 vite.config.ts 注册 /api/mood、/api/organize、/api/dj，覆盖 dev 和 preview。静态 dist 不会运行 Vite 插件。环境变量 MOOD_API_URL、MOOD_MODEL、MOOD_API_KEY 仅服务端使用。勿读取、打印、提交 .env.local 或将密钥放入 VITE_*。历史聊天曾暴露凭据，上线前由所有者撤换旧密钥。不要传密钥给下一个 AI。
- 本地默认，主动点击和确认才调用模型。整理发送标题、歌手、专辑、至多 600 字符歌词、音频摘要和时长。额外联网默认关闭。开启后用歌名歌手查 MusicBrainz，再按专辑和时长核对，未唯一命中尝试 Apple 音乐目录。目录缓存为进程内 24 小时。支持的通义接口请求 enable_search，无法保证每次调用都执行了检索。只有目录链接属于可核查的具体来源。无歌词和语种证据时宁缺勿猜。历史一次性 200 首实验授权不等于未来可以自动重复付费或上传。

## 用户长期约定

默认中文，先给简洁结论。用户学 AI 产品经理，希望知道选择原因、成本、可验证指标。全局规范继续维护 AGENTS.md。主题克制、图标优先、提供中文可访问名称、焦点、按下、进度和反馈。整行点播，入队独立，操作区勿触发行播放。标题与选项、分组与当前行区分明显。保留手动标签、自定义语种/心情、封面、歌单、固定复核入口。原型已有改词，不要把它写成从零首创。开工先看未提交状态，禁止 reset --hard、清理用户文件、覆盖 A 代码、删除个人数据库。每轮只提交相关文件，资料分类放在课程根目录，真实音乐和个人实验结果不入 Git。

## 2026-12-16 本地集成验证

- 48abde1 已合并 A 的自动对轴、后端及目录素材。后续将 MultiTrackCanvas 的主题切换重绘依赖移至调度 effect，消除 ESLint 冗余依赖提示。新分支与真实上游的关系见上文。之后多次 git fetch 仍失败，按 NEXT 第 1 步处理。
- ESLint 无报错，44 个 Vitest 测试、19 个隔离 Chrome Playwright 测试通过。Vite 构建含 tsc --noEmit 通过。全仓 format:check 报 54 个文件，含历史文件，未做大范围改写。曾有一次浏览器验证被自动审批额度阻断，后续已完成合并版回归。浏览器测试中的付费模型使用模拟响应。公开 Yellow / Coldplay 查询在 Apple 目录匹配到 Parachutes，MusicBrainz 曾返回 503。未再次触发真实付费增强。
- 另用独立 Chrome 在阻断健康检查时打开自动对轴并找到后端设置入口，页面含主 audio 及 A 的隐藏人声试听 audio。未完成 GPU 真任务、线上公开地址、生产付费 API 或真实多设备联调。先做 NEXT 2.1–2.3。当前资料不支持声称线上已包含 B 的所有本地功能。

## 2026-12-16 第二轮：2.1–2.3 联调与模拟对轴验证

- 分支 `integration/local-align-feedback`（HEAD a4d8bc4）之上新增两个 e2e 文件，**未提交、未推送**：`tests/e2e/ab-integration.spec.ts`、`tests/e2e/align-mock.spec.ts`。GitHub API 确认远端 main 仍为 b6fb207；`git fetch` 与 `-c http.sslBackend=openssl` 均因网络中断失败，本地仍保留 99843d5 合成快照，真实祖先未重建。
- 2.1 隔离 Chrome（channel chrome，dev 服务 http://127.0.0.1:5180）新增 e2e 通过：导入 ab-alpha / ab-beta 短音频与同名 LRC，核对 IndexedDB 里两首 ID 唯一、队列尾部按入队顺序追加且原 6 首演示曲顺序不变；歌词工作台改一句并保存，弹窗保持打开，导出 LRC 文本与写回内容一致；刷新后歌词、队列、ID 不变；全屏浮层切歌不串字幕；对轴页整体平移 +0.5s 后写回只改 alpha（[00:01.00] / [00:02.50]），beta 的 lrcRaw 逐字不变。截图与导出文件在 `test-results/ab-integration/`。
- 2.2 本机 127.0.0.1:8765 无 align-backend，未做真实 GPU 任务。离线模式页面显示「本地引擎离线（仅手动模式）」，手动平移与写回仍可用（截图 04）。模拟任务：`align-mock.spec.ts` 用 `page.route` 拦截 8765，覆盖 /health 通过、提交、轮询 queued→aligning→postprocessing→completed、写回曲库、撤销回对齐前、取消任务，全部通过；**仅为模拟响应，不等于真实 GPU 结果**。截图在 `test-results/align-mock/`。
- 2.3 线上部署：GitHub 仓库 homepage 字段为 https://echo-archive-eight.vercel.app，但本环境网络经代理无法访问 vercel.app（curl CONNECT 502、WebFetch fetch failed），主页及 /api/mood、/api/organize、/api/dj 的状态码、Content-Type、JSON 均未实测；该地址是否为答辩入口也需与 A 确认。
- 回归：ESLint、typecheck、44 条 Vitest、构建（`--outDir dist/merged-preview`，preview.config.ts 保留）通过；Chrome Playwright 共 21 条通过（原 19 条 + 新增 2 条）。首轮并行跑 20 条时 `listening.spec.ts` 第 1 条失败一次，单跑与整仓重跑均通过，按偶发记录，根因未定位。
- 下一步：在可访问公网的设备补做 2.3 三接口验收；网络恢复后按 NEXT 第 1 步重建真实 main 祖先；2.4 低负担冒烟测试需用户本人在独立浏览器完成。

## 2026-12-16 第三轮：网络恢复，NEXT 第 1 步完成（真实主线历史）

- `git ls-remote origin` 与 `git fetch origin` 恢复可用，远端 main 前进到 `38aa340`（`fix(align-backend): default cloudflared to http2 on Colab`，父提交即 b6fb207）。本地 `origin/main` 已更新为 38aa340。
- 按 NEXT 第 1 步重建：新分支 `integration/review-alignment` 直接基于真实 `origin/main`（38aa340），只 cherry-pick `b2f7920`（B 检查点 → d56a8b1）、`a4d8bc4`（交接与画布依赖修复 → 29192f6）、`4b7611e`（本轮两个 e2e → 040a720）。未挑选 99843d5 / 48abde1；`git log` 已无合成快照提交，`b6fb207` 为真实 commit 且 `origin/main` 是新分支祖先。已解除新分支 upstream，避免误推 origin/main。旧分支 `integration/local-align-feedback` 与 `snapshot/main-b6fb207` 原样保留。
- 与旧分支树差异仅 `align-backend/colab_launch.py`（+8 行），即 38aa340 带来的改动，属预期；B 与文档内容一致。
- 在新分支重新回归：ESLint、typecheck、44 条 Vitest、构建（dist/merged-preview）、Chrome Playwright 21 条全部通过。
- 2.3 仍受阻：`https://echo-archive-eight.vercel.app` 经当前代理返回 000/502，改用本机 VPN 后再补测。

## 2026-12-17 第四轮：2.5 最小安全与运维检查 + B 接口限流

- 用户明确：线上暂不检查（B 的部分未同步到线上），后续只在本地推进；遇到方案取舍先问用户。
- 把 `vite.config.ts` 里的 `/api/mood`、`/api/organize`、`/api/dj` 中间件抽到 `src/server/moodApi.ts`（`createMoodHandler`），行为保持不变，新增每客户端 40 次/分钟、全局 100 次/分钟、滚动 24 小时 300 次的付费调用上限（`MOOD_RATE_LIMIT`、`MOOD_GLOBAL_RATE_LIMIT`、`MOOD_DAILY_LIMIT` 可调），超限返回 429 + `Retry-After`；只统计真正发往上游的请求。新增 `src/tests/unit/moodApi.test.ts` 10 条。
- 检查结论写入 `docs/安全与运维检查.md`：前端与构建产物无密钥；A 的对轴后端存在上传无大小上限、歌词无长度上限、任务/文件无清理周期、无鉴权、CORS 通配等缺口，属 A 的范围且本机无法运行验证，**仅记录未修改，等用户决定**。
- 实测：typecheck、ESLint、moodApi 单测 10 条通过；5180 dev 上 GET /api/mood 返回 `{"model":"qwen-flash","host":"dashscope.aliyuncs.com"}`，无同源头的 POST 返回 403。

## 2026-12-17 第五轮：NEXT 3.1 第一步——纯音乐与语种可信度

- 规则调整（`src/utils/language.ts`）：缺少歌词时不再用歌名假名/谚文猜语种；统计前剔除「嗯/啊/哈」等语气词；补全文件语种标签别名（中文/英文/日文/韩文）并导出 `knownLanguage`；新增 `resolveLanguageSuggestion`：没有有效歌词且没有文件语种标签时，模型给的语种（包括“纯音乐”）一律不采信、留空待补充。`src/services/organize.ts` 接入该规则，并把整理面板「文件记录」里的语种规范化，修好“文件与模型一致才批量采纳”对语种不生效的问题。
- 新增 `scripts/eval-language.ts`（`npm run eval:language`），只读 `../测试素材/音乐导入/3-随机200首`，不写文件不联网。实测：旧规则作答 171、一致 162、误判 9、弃答 29；新规则作答 162、一致 162、误判 0、弃答 38。9 个误判全部是 36 首清单纯音乐（8 首无 LRC 按标题猜、1 首 LRC 只有语气词）；非纯音乐 164 首不变。结果与限制见 `docs/纯音乐与语种可信度评估.md`。
- 回归：typecheck、ESLint、56 条 Vitest（新增 moodApi 10 条、language 2 条）、Chrome Playwright 21 条全部通过。
- 未做（3.1 其余部分）：语种与「有无人声」拆成两维（需改数据模型/筛选/迁移，属产品取舍）；曲风/场景/心情分别归一化并保留原值与来源；翻唱/现场/伴奏/翻译 LRC 核验；无词人声固定样例（现有 200 首素材没有该标注）。

## 2026-12-17 第六轮：NEXT 3.1 第二步——语种与有无人声拆成两维

- `Song` 新增 `vocal`（有词/纯音乐/未知），`language` 不再包含「纯音乐」；旧数据迁移 v2→v3 把 `language: 纯音乐` 移到 `vocal`，并把无歌词却靠标题猜出的旧语种重置为 `待补充`。导入、补歌词、归档恢复、整理面板（新增「人声」字段与提示词）、编辑歌曲信息、曲库筛选（新增「人声」行）、统计（新增「人声分布」）、点歌意图、偏好学习特征同步接入；展示统一用 `displayLanguage()`。
- `detectVocal` 只认文件 `zxx`/「纯音乐」标签或有效歌词文本，缺 LRC 一律「未知」；字幕/制作名单说明行（如「本字幕由QQ音乐独家AI字幕技术生成」）不算歌词证据。
- 评估脚本 `npm run eval:language` 增加人声维度输出。200 首素材扫描：200 首均无语种/器乐内嵌标签；36 首清单纯音乐全部「未知」（0 误标纯音乐、0 标有词），164 首非纯音乐全部「有词」；语种误判仍为 0（旧规则 9）。结论：两维拆分只防止纯音乐污染语种，不能提高纯音乐自动识别率。详见 `docs/纯音乐与语种可信度评估.md`。
- 回归：typecheck、ESLint、58 条 Vitest（language 5 条，含迁移与字幕说明行）、Chrome Playwright 21 条（串行全过；并行跑时 `listening.spec.ts:2` 与 `member-b.spec.ts:3` 各偶发失败过一次，单独重跑及串行全跑均通过）。构建输出 `dist/merged-preview`，`dist/preview.config.ts` 保留。未推送、未部署。

## 2026-12-17 第七轮：NEXT 3.1 第三步——曲风、场景、心情分别归一化并保留原值来源

- 新增 `src/utils/tags.ts`：场景（深夜/专注/雨天）与心情（治愈/轻快/燃系/怀旧/浪漫/伤感/平静/紧张）各一张同义词表；自填词原样保留。`Song` 新增 `rawMoods`（被改写的原写法）、`genresOrigin`（file/model/manual），`rawGenres` 保留原始曲风写法；导入、归档恢复、编辑歌曲信息、听后标注、整理采纳/撤销均接入，撤销会恢复这些字段。
- 200 首清单没有曲风/心情/场景真值，本轮只加 `src/tests/unit/tags.test.ts` 3 条规则测试，不报告准确率数字。
- 回归：typecheck、ESLint、61 条 Vitest、Chrome Playwright 21 条（串行）全部通过；构建通过。未推送、未部署。
- 3.1 剩余：翻唱/现场/伴奏/翻译 LRC 核验；之后按 NEXT 进入 3.2 反馈成本可控。

## 2026-12-17 第八轮：NEXT 3.1 第四步——核验翻唱、现场、伴奏与翻译 LRC

- 新增 `src/utils/edition.ts`：识别现场版/翻唱/伴奏/改编混音四类版本标记（歌名、专辑、文件名），`editionCompatible` 要求目录条目与歌曲版本完全一致。
- `src/utils/recording.ts`：MusicBrainz 与 Apple 匹配都加版本核验，不把原版资料套到现场/翻唱/伴奏版本；匹配依据显示「版本」。`src/services/organize.ts`：联网核对无同版本结果时显示「未找到同版本目录」；伴奏版本在导入/补词/恢复/整理中记 `vocal: 纯音乐`、语种留空；提示词补充版本不得套用原版。
- 翻译 LRC（`src/utils/language.ts`）：新增 `isTranslationLrcName`、`stripTranslationLines`、`countTranslationLines`；`.t.lrc` 不当作原词导入，只有翻译文件时给出提示；原词内嵌双语翻译行时语言判定只用原词行，显示导出保留双语行；日/韩判定增加相对拉丁字母占优条件，避免去翻译行后英日混合歌误判日语。
- 评估（`npm run eval:language`，200 首）：43 首有 `.t.lrc`；41 首原词 LRC 内嵌翻译行，排除 1509 行；5 首带版本标记（2 现场、3 改编/混音）；语种作答 162、一致 162、误判 0、弃答 38，与第三步一致。详见 `docs/纯音乐与语种可信度评估.md` 第四步。
- 回归：typecheck、ESLint、66 条 Vitest（新增 edition 3 条、language +1、preferences +1）、Chrome Playwright 21 条（串行）、构建（dist/merged-preview，preview.config.ts 保留）全部通过。未推送、未部署。
- 3.1 剩余：目录不足或同名多版本强配的专项评估；无词人声样例。之后进入 NEXT 3.2 反馈成本可控。

## 2026-12-17 第九轮：NEXT 3.2 反馈成本可控

- 新增 `src/services/feedbackBudget.ts`：基础建议与个性化建议的分歧度（对称差/并集）、提问决策 `askReason`（分歧 ≥ 0.5 优先；否则 25% 随机抽样；最近 12 小时问过的歌手或第一曲风跳过）、`addAsk`/`recordAsk` 本地计数（显示/跳过/确认/修改/关闭提醒，最近 2 条只存歌 id、歌手、曲风、时间，不存歌词）。
- `src/services/learning.ts` 的 `useLearning` 增加 `askStats`。`ListeningFeedback.tsx`：卡片写明为何提问；× 改为「跳过」；45 秒未操作按跳过计；保存后区分确认（与原建议一致）/修改，并显示 10 秒「撤销」（恢复歌曲标签、学习样本、提问计数）；「不再提醒」记关闭。
- `LearningReport.tsx` 新增「听后提问」计数与样本不足提示（<5 次只展示计数不下结论）、「最近变化」最近 3 条反馈与总样本量；新增「清空提问统计」，重置学习同时清空。
- 单测 `feedbackBudget.test.ts` 5 条；e2e `listening.spec.ts` 改为分歧样例并新增跳过/撤销/关闭提醒用例（22 条）。回归：typecheck、ESLint、71 条 Vitest、22 条 Playwright（串行）、构建（dist/merged-preview）通过。未推送、未部署。详见 [反馈成本控制](反馈成本控制.md)。
- 用户实测反馈：演示曲目听完没有弹卡片。原因是演示曲自带心情标签、`moodOrigin` 为空但 `moods` 非空，被旧的候选条件排除。已改为「只要标签还没被本人确认过就可问」（含演示曲目、自动分析、批量采纳），并加「还没被问过时第一首必定问一次」；侧边栏「自动对轴」旁的「选做」徽标已删除。新增 e2e「演示曲目听完也会首次弹出听后卡片」，回归 23 条 Playwright 通过。
- 2026-12-18：用户实测快进不进弹卡（Chrome 的 played 只累计真实播放段，拖到结尾不计）；用户决定把收听门槛从八成降到五成，其余不变。`ASK_LISTEN_SHARE = 0.5` 抽为常量放进 `feedbackBudget.ts`，统计页文案同步改「听满五成」；e2e 增加 45% 不触发、55% 触发的边界检查；回归 23 条 Playwright 通过。
- 回归时发现「保存歌词」后立刻刷新会丢最后一次修改：IndexedDB 写入是异步排队，界面却同步提示「已保存」。`archiveStorage.ts` 新增 `flushStorage()` 等待所有排队写入提交，`LyricsModal` 改为提交完成才提示「歌词已保存」；`member-b.spec.ts` 该用例补上等待保存提示后再刷新。修复后 23 条 Playwright、71 条 Vitest 全过。

## 2026-12-18 第十轮：NEXT 3.3 让评估真正独立

- 新增 `src/services/evaluation.ts`：冻结快照类型 `FrozenPrediction`（baseline/personal/at/rules/model）、`RULES_VERSION = 'mood-rules-2'`、盲测配对分析 `buildEvaluation`（胜/平/负、平均 F1、需修改比例、平均耗时、按歌手/曲风分组、10 首以上按时间切前后半、排除项计数、词表外标签、非盲数据单列）。
- `learning.ts`：`freezeForSong` 在听后卡片展示时冻结两份预测存入 `useLearning.pending`；`recordFeedback` 优先使用冻结快照并写入 `Example.frozen/blind/elapsedMs/batchAdopted/at`，保存后清除 pending；`analyze` 在生成建议时写入 `moodSuggestion.frozen`；整理面板示例补 `blind:false` 与时间。旧数据无快照仍可记，但标为“未冻结”不进配对。
- 新增 `src/modules/stats/EvaluationReport.tsx` 挂在统计页：盲测配对与排除说明、采纳/修改/批量单列为非盲、样本 <5 只记数、关闭本地学习回基线的提示与排查顺序（覆盖→词表→阈值→模型偏差）。
- 单测 `src/tests/unit/evaluation.test.ts` 3 条；e2e `listening.spec.ts` 断言冻结快照与统计页独立评估区块。回归：typecheck、ESLint、74 条 Vitest、23 条 Chrome Playwright（串行）、构建（dist/merged-preview）通过。未推送、未部署。详见 [独立评估](独立评估.md)。
- 剩余：2.4 真实用户冒烟测试（需用户本人操作）；3.5 课程和面试材料见下一轮。

## 2026-12-18 第十一轮：NEXT 3.5 课程与面试材料

- `docs/acu-log.md`：补全旧的 ACU-03（LRC 偏移钳制与校验）、ACU-04（搜索严格/模糊与空状态）；新增 ACU-07（语种/纯音乐可信度）、ACU-08（反馈成本控制）、ACU-09（反馈前冻结与评估偏差）。
- `docs/project-report.md`：更新成员 B 交付清单、当前可追溯的测试数字（14 个 Vitest 文件 74 条、23 条 Playwright 串行、typecheck/lint/build 通过）、成员 B 的反思与失败修正（演示曲漏弹卡片、快进不计门槛、事后重算偏差）。
- 新增 `docs/adr/ADR-003-personalization-and-evaluation.md`：本地轻量学习、选择性提问与反馈前冻结评估的方案对比、决定与约束。
- 本轮为文档改动，不改运行时代码；测试数字沿用上一轮实测，未新增功能。未推送、未部署。
- 计划内仅剩 2.4 真实用户低负担冒烟测试，需要用户本人操作（实际听满五成、保存一条自选标签、确认重开保留、关闭偏好不再训练、390px 与桌面）。

## 2026-12-18 接手审查

检查起点 a1f8b50。已验证本地 origin/main 38aa340 是当前分支祖先。A/B 选中曲目 ID、模拟对轴写回、撤销、人工评估冻结、语种弃答均有代码与测试支撑。语种 36 首纯音乐从 9 个错误判定降到 0 的方式是全部留空，不得声称已正确识别 36 首。个人学习有效性仍需自然积累反馈。

审查发现听后保存未等待数据库、存储层吞掉异常、撤销整曲快照会覆盖后续修改、500 条窗口已满时按条数撤销失效。已让等待写入的调用者收到失败，撤销仅恢复本次心情字段和对应样本，保留后续修改。不同存储分开提交，极端故障仍可能部分成功，不能承诺跨库原子回滚。实际播放达一半才具备询问资格，抽样与冷却仍生效。关闭学习仍可保存标签。搜索字段按曲目对象缓存，后续更新需保持不可变写法。

本地验证通过 lint、包含 tsc 的构建、14 文件 74 单测、27 项串行 Chrome 测试、4 个改动代码文件 Prettier。使用内置 WAV 实际播放并刷新，桌面学习开启、390px 学习关闭。另测写入异常、满 500 条撤销保留后续歌词。5000 首模拟搜索 P95 首轮 112 ms，缓存后复测 25 ms，机器负载不同，仅作观察。未代替用户评价主观听感。按既有范围未连接真实 GPU、生产站点和付费服务，未推送。

## 自动分析与本地语义更新

以[智能分析与语义记忆](智能分析与语义记忆.md)为准。点歌统一入口，陌生场景和新歌在一次授权后自动处理，保留本机模式、人工修正、预算和失败降级。旧版手动模型增强流程仅作历史记录。单独的智能整理实验和联网核对仍需独立授权。

## Vercel 联调发布

仓库的 api/[kind].ts 提供与本地相同的三个 AI 路由。未配置时 GET 返回 model 为 null，POST 返回 503，仍可离线检索。由 Vercel 项目管理员在 Production 侧配置 MOOD_API_URL（完整 HTTPS Chat Completions 地址）、MOOD_MODEL、MOOD_API_KEY 和 ECHO_TEAM_CODE（至少 16 位独立随机码），重新部署。只向组员私下分享体验码，禁止共享模型密钥或使用 VITE_ 前缀。首次返回 401 时页面询问体验码，取消则关闭自动云端。服务端按实例限流，费用硬上限须在模型供应商侧另外配置。GPU 对轴使用独立后端地址，不在 Vercel 上运行。

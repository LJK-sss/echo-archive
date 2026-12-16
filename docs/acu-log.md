# ACU 过程留痕日志（AI Collaboration Units）

> **填写规范（对照课程要求 Slide 11–12）：**  
> 每组至少沉淀 **3–5 条**真实协作记录；**“我的判断”**与**“结果与验证”**缺一不可。  
> 禁止写“我让 AI 写了 XXX，写得很好”这类无法核查的空话。

---

## 记录模板（复制使用）

```markdown
### ACU-XX：[模块名] 一句话概括解决的具体问题
- **记录人：** 成员 A / 成员 B
- **关联提交 / 文件：** `git commit hash` 或 `src/...`
- **① 任务与情境：** 当时在实现什么功能，卡在哪个具体问题或边界异常上？
- **② AI 的参与：** AI 给出了什么方案、关键代码或测试建议？
- **③ 我的判断：** 哪些部分合理可直接采纳？哪些部分存在缺陷/隐患（如空值、死循环、样式遮挡、弱断言）？判断依据是什么？
- **④ 结果与验证：** 最终保留或改写了什么代码？通过哪条单元测试 / Playwright 脚本 / 截图验证有效？
```

---

## 待补全高价值 ACU 清单（开发时边做边填）

### ACU-01：[GlobalPlayer] 进度条拖拽与 audio `timeupdate` 冲突防回弹
- **记录人：** 成员 A
- **关联文件：** `src/modules/player/GlobalPlayer.tsx`、`src/modules/player/playerShared.ts`、`src/tests/unit/player.test.tsx`
- **① 任务与情境：** 用户拖拽播放进度条时，`<audio>` 每秒触发多次 `timeupdate` 覆盖 `currentTime`，导致滑块在拖动过程中频繁跳回原位置。
- **② AI 的参与：** 给出了在组件内维护 `isDragging` 局部状态锁与 `useAudioProgress` 同步 Hook 的方案。
- **③ 我的判断：** 仅拦截 `timeupdate` 还不够，必须将预览时间 `dragTime` 与真实提交 `seek()` 分离（拖动中仅更新视觉进度，松手再提交），且对未就绪/无限值时长做安全钳制。
- **④ 结果与验证：** 已在 `src/modules/player/playerShared.ts` 与 `PlayerSliders.tsx` 落地拖动锁，并通过 `src/tests/unit/player.test.tsx` 单元测试验证。

### ACU-02：[Store] 音频加载失败自动跳过机制的死循环防护
- **记录人：** 成员 A
- **关联文件：** `src/store/useMusicStore.ts`、`src/tests/unit/store.test.ts`
- **① 任务与情境：** 希望曲目播放报错时自动跳过下一首，但若整个队列的音频均损坏，连续触发 `onError` 会导致无限循环切歌。
- **② AI 的参与：** 初始逻辑仅在 `handleAudioError` 中直接调用 `nextSong()`，未记录失败历史。
- **③ 我的判断：** 发现缺失退出条件；应通过参数或队列可用性校验，当检测到所有队列曲目均在失败集合中时立即停止自动切歌并置 `isPlaying = false`，同时弹出明确告警 Toast。
- **④ 结果与验证：** 已在 `src/store/useMusicStore.ts` 实现循环计数/失败集合保护，并在 `src/tests/unit/store.test.ts` 中编写边界用例 `stops auto-skipping when all songs in queue fail` 验证通过（`npm run test`）。

### ACU-03：[Lyrics] LRC 时间轴 `±0.5s` 整体偏移的负值钳制与格式校验
- **记录人：** 成员 B
- **关联文件：** `src/utils/lrc.ts`、`src/modules/lyrics/LyricsModal.tsx`
- **① 任务与情境：** *(开发时填写)*
- **② AI 的参与：** *(记录 AI 给出的正则与偏移逻辑)*
- **③ 我的判断：** *(说明为何需要 `Math.max(0, sec + delta)` 钳制及保存前合法性校验)*
- **④ 结果与验证：** *(记录 `lrc.test.ts` 与浏览器复核验证结果)*

### ACU-04：[Library] 严格匹配 vs 模糊包含搜索边界与空状态处理
- **记录人：** 成员 B
- **关联文件：** `src/modules/library/LibraryView.tsx`、`tests/e2e/...`
- **① 任务与情境：** *(开发时填写)*
- **② AI 的参与：** *(记录 AI 初版筛选实现)*
- **③ 我的判断：** *(记录大小写、空格 Trim、严格词元比对与无结果空状态重置的判断)*
- **④ 结果与验证：** *(记录 Playwright E2E 脚本验证结果)*

### ACU-05：[AlignLab / Backend] 前后端解耦与离线降级设计
- **记录人：** 成员 A
- **关联文件：** `src/modules/align-lab/alignApi.ts`、`src/modules/align-lab/AlignLabPanel.tsx`、`align-backend/server/app.py`、`src/tests/unit/alignLab.test.ts`
- **① 任务与情境：** 需要为曲库接入真实人声分离与 TIFA 强制对齐，但项目前端部署在 Vercel 静态托管，且演示现场笔记本不便长期离电跑重型模型。
- **② AI 的参与：** 提出了独立 Python FastAPI 推理后端（`align-backend/`）+ 前端轮询接入 + 无后端时优雅降级方案。
- **③ 我的判断：** 采纳解耦架构，同时要求将分离后的人声 WAV 按音频 SHA-256 缓存以加速重跑调参，并确保前端在后端离线时仍可完整使用本地 25ms PCM 波形提取与手动拖拽对齐。
- **④ 结果与验证：** 已完成 `alignApi.ts` 轮询/健康检查封装与 `AlignLabPanel` 联动，并通过 `src/tests/unit/alignLab.test.ts`（9 条单测）及 `npm run build` 验证。

### ACU-06：[AlignLab / Backend] 双语歌词预处理、真任务取消与前后对比轨
- **记录人：** 成员 A
- **关联文件：** `align-backend/align_engine/health.py`、`align-backend/server/jobs.py`、`src/modules/align-lab/MultiTrackCanvas.tsx`
- **① 任务与情境：** 实测英文歌《BACK TO LIFE》时，交替排列的中文翻译行被送入 TIFA，导致 40 余句未演唱翻译被挤压成 `<=0.45s` 瞬移句（`badScore=57`）；同时前端取消轮询无法释放后端 GPU 队列，盲跑全局 TIFA 也易在已有 LRC 的歌曲上产生漂移。
- **② AI 的参与：** 分析了双语行结构、单 GPU 队列阻塞点以及已有 LRC 锚点与可选 `faster-whisper-large-v3` 联合对齐策略。
- **③ 我的判断：** 拒绝仅在前端简单删行，决定在后端统一执行“制作人/署名清洗 + 双语翻译剥离 + 对齐后回填 `原文 / 翻译`”；新增 `POST /api/align/jobs/{jobId}/cancel` 终止子进程释放 GPU；同时在前端 `MultiTrackCanvas` 增加“对轴前 vs 对轴后”双歌词对比轨方便人工核验。
- **④ 结果与验证：** 前后端联调验证通过，`vitest run`（5 个测试文件共 34 条用例）与 `tsc --noEmit` 全部通过。

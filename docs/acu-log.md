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
- **关联文件：** `src/utils/lrc.ts`、`src/modules/lyrics/LyricsModal.tsx`、`src/tests/unit/lrc.test.ts`
- **① 任务与情境：** 用户需要整体平移歌词时间轴（如 ±0.5s）和单句微调（如 ±0.1s）；若某句时间戳本来就接近 0，再往负方向偏移会产生负时间并显示成 `-1:59` 之类，单句提前后还可能排到上一句前面。
- **② AI 的参与：** AI 给出 `shiftLrcOffset(raw, deltaSec)` 与 `shiftSingleLrcLine(lines, index, deltaSec)`：`timeSec` 用 `Math.max(0, Number((timeSec + delta).toFixed(2)))` 钳制并保留两位小数，整体偏移后反序列化为标准 LRC，单句调整后按时间重新排序；保存前用 `validateLrcRaw` 检查至少有一条合法时间戳。
- **③ 我的判断：** 负值必须钳到 0 而不是截断整句；整体偏移保留原行顺序，单句调整必须重排以免高亮顺序错乱；没有合法时间戳的文本不能写入，否则后续解析和播放同步都会失效。
- **④ 结果与验证：** `src/tests/unit/lrc.test.ts` 覆盖乱序时间戳排序、向后偏移负值钳制到 `00:00.00`、单句 ±0.1s 偏移与排序、播放高亮边界和 LRC 文本校验，全部通过；歌词弹窗保存路径由 `member-b.spec.ts` 浏览器用例验证。

### ACU-04：[Library] 严格匹配 vs 模糊包含搜索边界与空状态处理

- **记录人：** 成员 B
- **关联文件：** `src/modules/library/LibraryView.tsx`、`tests/e2e/member-b.spec.ts`
- **① 任务与情境：** 曲库搜索需要同时支持“严格匹配”（如按歌名/歌手精确找）和“模糊包含”，还要处理前后空格、大小写、筛选无结果时的空状态，不能继续显示上一次的旧列表让人误以为匹配成功。
- **② AI 的参与：** AI 初版实现了搜索框、严格/模糊切换和字段过滤，查询统一 `trim().toLocaleLowerCase()` 后比较。
- **③ 我的判断：** 大小写和首尾空格必须先归一，否则用户搜 `稻香 ` 就找不到；严格匹配用整值相等而不是可编辑拼写的一部分，模糊模式才用包含；无结果时展示明确的“未找到歌曲”状态，并保留清空/切换模式入口，避免空白页面。
- **④ 结果与验证：** Playwright 用例 `tests/e2e/member-b.spec.ts` 的“filters the library, queues a track and plays audio”验证模糊搜索、严格模式、无结果提示、入队并实际播放；分组/移动端宽度用例同时验证 390px 无横向溢出。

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

### ACU-07：[Language / Vocal] 标题猜语种误判 9 首与纯音乐缺词被当作语种问题

- **记录人：** 成员 B
- **关联文件：** `src/utils/language.ts`、`src/utils/edition.ts`、`scripts/eval-language.ts`、`docs/纯音乐与语种可信度评估.md`
- **① 任务与情境：** 200 首素材里清单标了 36 首纯音乐，但多数没有 LRC，旧逻辑靠歌名猜语种，200 首样本上出现 9 首语种误判，还把「缺歌词」和「纯音乐」混在一起。
- **② AI 的参与：** AI 建议把语种与有无人声拆成两维，语种只在歌词有效文本或内嵌标签足够时才作答，没把握留空；同时识别 `.t.lrc` 翻译文件、剔除双语翻译行与字幕制作说明行、加版本标记核验。
- **③ 我的判断：** 缺歌词不等于纯音乐，纯音乐也不能再占用语种字段；宁可弃答也不猜。翻译行和「本字幕由QQ音乐…生成」这类说明行不是歌词证据，必须剔除，否则会出现去掉翻译后英日混合歌被误判日语的问题。版本核验必须严格到现场/翻唱/伴奏/改编完全一致才套用目录资料。
- **④ 结果与验证：** 语种作答 162 首全部与清单一致、误判从 9 降到 0、弃答 38；36 首纯音乐全部保持「未知」（0 误标纯音乐）；43 个翻译 LRC 不当作原词，41 首原词内嵌翻译行排除 1509 行。回归 66 条 Vitest、21 条 Playwright 通过（该轮节点）。

### ACU-08：[Feedback] 用户只想听歌不想当标注员，如何降低反馈成本

- **记录人：** 成员 B
- **关联文件：** `src/services/feedbackBudget.ts`、`src/modules/player/ListeningFeedback.tsx`、`src/modules/stats/LearningReport.tsx`、`docs/反馈成本控制.md`
- **① 任务与情境：** 旧版听满八成会弹卡片问心情标签，用户实测反馈“不想被逐首追问”；且第一版改成只问自动分析歌曲后，演示曲自带标签被漏掉，用户接口实测完全看不到卡片。
- **② AI 的参与：** AI 提出基础建议与个性化建议分歧度（对称差/并集）≥0.5 才优先问，其余 25% 随机抽样；12 小时内问过的歌手/曲风跳过；卡片写清为何问、可跳过、保存后 10 秒撤销；本地只记次数不存歌词。
- **③ 我的判断：** 不能为了收集数据全量追问，也不能把代价藏起来；用户明确把实际播放门槛从八成降到五成（拖动进度条/快进不计，因为 Chrome 只累计真实播放段），并删掉侧边栏「选做」徽标。候选范围要包含演示曲等一切“未被本人确认”的标签，并在第一次听完时必问一次，否则用户根本看不到功能。
- **④ 结果与验证：** 单测 `feedbackBudget.test.ts` 5 条；e2e `listening.spec.ts` 覆盖 45% 不弹 / 55% 弹、跳过、撤销恢复、关闭提醒、演示曲首弹；回归 71 条 Vitest、23 条 Playwright 通过。统计页在样本 <5 次只展示计数不下结论。

### ACU-09：[Evaluation] 用事后模型证明自己：评估偏差与反馈前冻结预测

- **记录人：** 成员 B
- **关联文件：** `src/services/evaluation.ts`、`src/services/learning.ts`、`src/modules/stats/EvaluationReport.tsx`、`src/tests/unit/evaluation.test.ts`
- **① 任务与情境：** 旧统计页在保存听后标注时才用当前模型重算“个性化预测”，模型已被其他反馈更新，等于用事后知识评估事前建议；展示推荐后点采纳的记录也混在一起，无法说明个性化是否真的更好。
- **② AI 的参与：** AI 给出冻结快照方案：建议生成时、听后卡片展示时分别冻结基础/个性化预测、时间、规则版本与模型版本；`recordFeedback` 只读快照不重算；报告把盲测配对与非盲采纳/修改/批量单列，排除重复反馈、曾批量采纳、版本标记、同名多版本与未冻结样本，并按歌手/曲风与时间前后半切分。
- **③ 我的判断：** 评估口径必须事前定稿，否则指标再高也不可信；非盲数据（看到推荐后再采纳）不能当盲测真值；样本不足 5 首只记数不给结论，10 首以上才做时间切分；指标下降先查覆盖、词表、阈值和分布偏差，不先怪算法。保留关闭本地学习的开关，关掉即回到基础建议。
- **④ 结果与验证：** 单测 `evaluation.test.ts` 3 条验证快照不随模型变化及排除项；e2e `listening.spec.ts` 断言保存后的示例带冻结快照、统计页显示「独立评估 · 反馈前冻结预测」与「盲测可配对 1 首」；回归 74 条 Vitest、23 条 Chrome Playwright（串行）、typecheck、ESLint、构建全部通过。未推送、未部署。

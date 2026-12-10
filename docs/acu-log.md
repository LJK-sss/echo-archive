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
- **关联文件：** `src/modules/player/GlobalPlayer.tsx`
- **① 任务与情境：** *(开发时填写：拖拽进度条时每秒触发 4 次 `timeupdate`，滑块频繁跳回原位置)*
- **② AI 的参与：** *(记录 AI 给出的方案)*
- **③ 我的判断：** *(记录为什么决定引入 `isDragging` 锁与松手 `onChange/onMouseUp` 提交 seek)*
- **④ 结果与验证：** *(记录实际改动与测试结果)*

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

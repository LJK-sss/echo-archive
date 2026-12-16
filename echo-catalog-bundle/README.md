# EchoArchive 精选曲库元数据与 LRC 歌词交付包（100 首）

本交付包从全库 1884 首中精选出 **100 首**（覆盖 77 位歌手与全部 6 种语种，其中 90 首带完整 LRC 歌词），用于接入 **AI 点歌台（基于 LRC 歌词分析）** 与 **曲库检索/统计演示**。包内仅含元数据与 LRC 歌词，**不包含音频文件**，体积极小、页面秒开且已全部统一为 `UTF-8` 编码。

---

## 目录结构

```text
echo-catalog-bundle/
├── README.md                     # 本接入说明
├── catalog.json                  # 100 首精选歌曲元数据总表
├── lrc-chunks/
│   └── chunk-0.json              # 90 首 LRC 歌词原文（单分片，{ "cat-0001": "[00:00.00]...", ... }）
└── 曲库歌曲基础表-100首.csv       # 对应的 100 首基础参考表
```

---

## 推荐放置路径

将 `catalog.json` 和 `lrc-chunks/` 复制到项目 `public/data/` 目录下：

```text
public/data/catalog.json
public/data/lrc-chunks/chunk-0.json
```

即可在前端直接通过 `/data/catalog.json` 与 `/data/lrc-chunks/chunk-0.json` 读取。

---

## `catalog.json` 字段契约（对齐 `src/types/music.ts`）

```json
{
  "id": "cat-0001",
  "title": "...",
  "artist": "...",
  "album": "...",
  "year": 2015,
  "language": "国语",
  "languageInferred": true,
  "moods": [],
  "durationSec": 224,
  "audioUrl": "/audio/metadata-only.mp3",
  "isDemoBrokenAudio": true,
  "hasLrc": true,
  "lrcChunk": 0
}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 全局唯一编号 `cat-0001` ~ `cat-0100`，不与现有演示曲 `song-01` ~ `song-10` 冲突。 |
| `title` / `artist` / `album` | 来自音频内嵌标签（100% 完整）。 |
| `durationSec` | 真实音频时长（秒，四舍五入，100% 完整）。 |
| `year` | 音频内嵌年份（25 首有真实年份，其余缺失的统一填 `0`，前端建议 `year > 0` 时再展示）。 |
| `language` / `languageInferred` | 语种分布：国语 45、日语 25、英语 16、纯音乐 10、韩语 3、粤语 1。 |
| `moods` | 预留为空数组 `[]`，交由 AI 点歌/歌词分析模块生成或填充。 |
| `audioUrl` / `isDemoBrokenAudio` | 固定指向不存在路径 `/audio/metadata-only.mp3` 且标记为 `true`；点击播放时自动走坏轨提示并跳过，**不占用音频空间**。 |
| `hasLrc` / `lrcChunk` | `hasLrc: true` 表示有对应 LRC（共 90 首，全部在 `chunk-0.json`）；10 首纯音乐为 `hasLrc: false, lrcChunk: null`。 |

---

## 前端快速接入示例

```ts
const [catalog, lrcById] = await Promise.all([
  fetch('/data/catalog.json').then((r) => r.json()),
  fetch('/data/lrc-chunks/chunk-0.json').then((r) => r.json()),
]);
// 获取单首歌的 LRC 原文：lrcById[song.id] ?? ''
```

> 清洗纯歌词文本可直接复用项目现成的 `parseLrc(lrcRaw).map((l) => l.text).join('\n')`（位于 `src/utils/lrc.ts`）。

---

## 联调注意事项

1. **AI 检索不要过滤 `isDemoBrokenAudio`**：现有 `src/utils/aiMatcher.ts` 默认过滤了 `isDemoBrokenAudio`，接入本包时请放行 `cat-*` 曲目参与 AI 推荐（可在卡片上展示「仅元数据/无音频」徽标）。
2. **默认播放队列**：初始化不要把 100 首无音频曲目全塞进默认播放队列，保持默认队列仅含可播放演示曲即可。

# EchoArchive Align Backend（人声分离 + LRC/Whisper 锚点 + TIFA 强制对齐引擎）

独立、可复用的本地 Python GPU 音频对齐后端，核心管线（`align_engine/`）与 Web 服务层（`server/`）完全解耦，可直接通过 CLI 调用、接入 EchoArchive 前端 `modules/align-lab`，或迁移至个人桌面工作台。

---

## 目录结构

```text
align-backend/
├── align_engine/          # 独立核心包（零 Web 框架耦合）
│   ├── config.py          # 路径、预设模型、语种映射、Whisper/FFmpeg 自动发现
│   ├── health.py          # 歌词清洗、双语剥离/回填、LRC 锚点提取、重叠/尾音后处理、5 项健康度体检
│   ├── whisper_anchor.py  # 本地 faster-whisper-large-v3 按需加载、VAD 粗锚点、错歌快筛与显存即时释放
│   └── pipeline.py        # 转码 -> SHA-256 人声缓存分离 -> 锚点/分窗 TIFA 对齐 -> 体检（含取消令牌与 CLI）
├── server/                # FastAPI 异步任务封装层
│   ├── jobs.py            # 单 GPU 队列工作线程 + 状态机 + 真·任务取消
│   └── app.py             # CORS、/health、/api/align/jobs、/cancel、Range 人声流试听
├── run_server.py          # uvicorn 启动入口（默认 127.0.0.1:8765）
├── requirements.txt       # 依赖清单
└── README.md
```

---

## 快速启动

本机 GPU 虚拟环境与模型目录位于 `D:\build\`（避免大文件进入 Git）：

- 虚拟环境：`D:\build\align-backend-venv`（Python 3.12 + PyTorch CUDA + `audio-separator[gpu]` + `onnxruntime-gpu` + `faster-whisper`）
- 分离模型缓存：`D:\build\align-models`
- 人声 WAV 缓存：`D:\build\align-cache\vocals`
- TIFA 模型与推理脚本：`D:\APP_Convenient\winui\backend\models\tifa`
- 本地 Whisper 离线快照（默认）：`C:\Users\游戏糕手灵御\AppData\Local\Lyric2TTML\models\hf_cache\models--Systran--faster-whisper-large-v3\snapshots\modelscope-v1`

### 1. 启动 HTTP 服务

```powershell
& "D:\build\align-backend-venv\Scripts\python.exe" "C:\Users\游戏糕手灵御\Desktop\web编程\大作业\align-backend\run_server.py"
```

默认监听 `http://127.0.0.1:8765`（已开启全量 CORS 及 `Content-Range` / `Accept-Ranges` 暴露头）。

### 2. 独立 CLI 调用（不依赖 FastAPI）

```powershell
& "D:\build\align-backend-venv\Scripts\python.exe" -m align_engine.pipeline `
  --audio public\audio\song-01.mp3 `
  --lyrics lyrics.lrc `
  --preset fast `
  --language zh `
  --input-mode lrc `
  --strategy lrc_anchor `
  --out-lrc aligned.lrc
```

> 迁移到桌面工作台时，可通过环境变量覆盖所有路径：`TIFA_ROOT`、`WHISPER_MODEL_DIR`、`SEPARATOR_MODEL_DIR`、`ALIGN_CACHE_DIR`、`ALIGN_UPLOAD_DIR`、`FFMPEG_BIN`、`SEP_MODEL_FAST`、`SEP_MODEL_HQ`、`ALIGN_HOST`、`ALIGN_PORT`。

---

## HTTP 接口规范（供 `modules/align-lab` 对接）

### 1. `GET /health`

返回服务就绪状态、GPU/CUDA 信息、Whisper 就绪状态、可用对齐策略、预设与语种：

```json
{
  "status": "ok",
  "gpu": {
    "available": true,
    "name": "NVIDIA GeForce RTX 4070 Laptop GPU",
    "totalVramMb": 8187.5,
    "freeVramMb": 7068.0,
    "allocatedVramMb": 0.0,
    "cudaVersion": "12.6",
    "torchVersion": "2.14.1+cu126"
  },
  "ffmpegReady": true,
  "tifaReady": true,
  "whisperReady": true,
  "strategies": ["tifa_global", "lrc_anchor", "whisper_tifa"],
  "inputModes": ["txt", "lrc"],
  "presets": {
    "fast": {
      "label": "Fast (MDX-Net Kim_Vocal_2)",
      "modelFilename": "Kim_Vocal_2.onnx",
      "description": "轻量 MDX-Net 人声分离模型，速度快、显存占用低，适合日常对齐。"
    },
    "hq": {
      "label": "HQ (BS-Roformer)",
      "modelFilename": "model_bs_roformer_ep_317_sdr_12.9755.ckpt",
      "description": "高保真 BS-Roformer 人声分离模型，去伴奏/和声更干净，耗时略长。"
    }
  },
  "languages": ["zh", "zh+en", "ja", "yue"]
}
```

### 2. `POST /api/align/jobs`

`Content-Type: multipart/form-data`

| 字段             | 类型            | 默认值          | 说明                                                                                                                                                                                                                           |
| ---------------- | --------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audio`          | File            | 必填            | 音频文件（`.mp3` / `.wav` / `.m4a` / `.flac` 等）                                                                                                                                                                              |
| `lyrics`         | string          | 必填            | 纯文本歌词或 LRC 文本                                                                                                                                                                                                          |
| `separateVocals` | boolean         | `true`          | 是否开启人声分离（干声可设为 `false` 跳过）                                                                                                                                                                                    |
| `preset`         | string          | `"fast"`        | `"fast"` 或 `"hq"`                                                                                                                                                                                                             |
| `language`       | string          | `"zh"`          | `"zh"` / `"zh+en"` / `"ja"` / `"yue"`                                                                                                                                                                                          |
| `offsetSec`      | number          | `0.0`           | 前奏裁剪偏移（秒），对齐后时间戳统一回加                                                                                                                                                                                       |
| `stripBilingual` | boolean         | `true`          | 是否自动剥离非国语歌曲的双语中文译文并在对齐后回填（支持斜杠同行与交替行格式）                                                                                                                                                 |
| `inputMode`      | string          | `"txt"`         | 输入类型：`"txt"`（纯文本）或 `"lrc"`（保留原 LRC 时间戳作为粗锚点）                                                                                                                                                           |
| `alignStrategy`  | string          | `"tifa_global"` | 对齐策略：`"tifa_global"`（全局对齐）、`"lrc_anchor"`（自动清洗瞬移/倒挂/塌缩坏锚点 + 未锁定时 `±2.0s` 防跑飞护栏，锚点不足自动回退）、`"whisper_tifa"`（本地 `faster-whisper-large-v3` VAD 锚点 + 错歌快筛 + 分窗 TIFA 精修） |
| `refineFromLine` | integer \| null | `null`          | 可选（1-based，需配合 `inputMode="lrc"`，范围 `1..有效歌词行数`）：锁定前 `refineFromLine - 1` 句原时间戳（0 秒改动），以最后一句锁定锚点为起点只对第 `refineFromLine` 句至歌尾重新对齐                                        |

立即返回 **HTTP `202 Accepted`**：

```json
{
  "jobId": "b445387bc7ac",
  "status": "queued",
  "progress": 0,
  "message": "任务已进入队列，等待 GPU 资源..."
}
```

### 3. `GET /api/align/jobs/{jobId}`

轮询接口，状态机依次经过：
`queued` → `transcoding` → `separating` → `whisper_anchoring`（仅 `whisper_tifa`）→ `aligning` → `postprocessing` → `completed` / `failed` / `cancelled`。

完成时返回示例：

```json
{
  "jobId": "b445387bc7ac",
  "status": "completed",
  "progress": 100,
  "message": "对齐完成",
  "elapsedSec": 14.707,
  "result": {
    "alignedLrcRaw": "[00:30.84]对这个世界如果你有太多的抱怨\n[00:34.27]跌倒了就不敢继续往前走\n...",
    "lines": [
      {
        "index": 0,
        "beginSec": 30.84,
        "endSec": 34.12,
        "text": "对这个世界如果你有太多的抱怨",
        "issues": []
      }
    ],
    "healthReport": {
      "totalLines": 44,
      "badScore": 0,
      "zeroStartCount": 0,
      "early3Count": 0,
      "introSqueeze": false,
      "teleportCount": 0,
      "stretchCount": 0,
      "overlapCount": 0,
      "overlapsFixedCount": 0,
      "tailsTrimmedCount": 0,
      "skippedTokensCount": 0,
      "skippedRatio": 0.0,
      "mismatchWarning": false,
      "mismatchReason": null,
      "summary": "对齐质量良好，未发现明显时间轴异常。"
    },
    "vocalsAudioUrl": "/api/align/vocals/88b718a36a1cf01c_fast.wav",
    "cacheKey": "88b718a36a1cf01c_fast",
    "durationSec": 223.453,
    "cacheHit": true,
    "separateVocals": true,
    "preset": "fast",
    "language": "zh",
    "offsetSec": 0.0,
    "inputMode": "txt",
    "alignStrategy": "whisper_tifa",
    "strategyUsed": "whisper_tifa",
    "strategyNote": "Whisper 提取 28 段语音，命中 40/44 句（重合度 82.4%），切分 5 窗送入 TIFA 精细收口",
    "whisperInfo": {
      "segmentCount": 28,
      "matchedLineCount": 40,
      "overlapRatio": 0.824,
      "detectedLanguage": "zh",
      "windowCount": 5
    },
    "timing": {
      "transcodeSec": 0.012,
      "separateSec": 0.0,
      "whisperSec": 9.42,
      "alignSec": 4.85,
      "postprocessSec": 0.002,
      "totalSec": 14.31
    },
    "vramPeakMb": 1820.5,
    "preprocessedInfo": {
      "rawLineCount": 46,
      "alignedLineCount": 43,
      "creditsRemovedCount": 3,
      "translationsStrippedCount": 42,
      "bilingualMode": "inline",
      "lrcAnchorCount": 43
    }
  }
}
```

### 4. `POST /api/align/jobs/{jobId}/cancel`

真·任务取消接口，用于立即释放单 GPU 队列与显存：

- 若任务处于 `queued`：直接标记为 `cancelled`，工作线程轮到时立即跳过并清理临时文件；
- 若任务正在运行：设置 `cancel_event`，若正在执行 `ffmpeg` 或 `tifa` 子进程则立即 `terminate()/kill()`；若处于 `audio-separator` 或 `faster-whisper` 阶段，在分段/阶段边界立即中断、卸载模型并执行 `gc.collect()` + `torch.cuda.empty_cache()`。

返回示例：

```json
{
  "jobId": "b445387bc7ac",
  "status": "cancelled",
  "progress": 65,
  "message": "任务已取消，正在中断推理子进程并释放 GPU 显存...",
  "createdAt": 1797416000.123,
  "updatedAt": 1797416002.456,
  "elapsedSec": 2.333
}
```

### 5. `GET /api/align/vocals/{cacheKey}.wav`

分离后人声 WAV 流式试听/下载接口，完整支持 HTTP `Range` 请求（返回 `206 Partial Content`、`Content-Range` 与 `Accept-Ranges: bytes`），可直接绑定至前端 `<audio src="http://127.0.0.1:8765/api/align/vocals/..." />` 实现自由拖拽进度。

---

## 8GB 显存串行安全约定

单 GPU 工作线程严格保证 **人声分离（`audio-separator`）→ `faster-whisper-large-v3`（`int8_float16` + VAD）→ `TIFA`（独立子进程）** 绝不同时常驻显存：每完成一个阶段（或被取消时），立即释放模型句柄并执行 `gc.collect()` + `torch.cuda.empty_cache()`。

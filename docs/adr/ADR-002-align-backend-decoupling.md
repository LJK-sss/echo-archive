# ADR-002：自动对轴实验室（`align-lab`）前后端解耦与多策略对轴架构

- **状态：** 已采纳 (Accepted)
- **日期：** 2026-12-16
- **决策人：** 成员 A

## 1. 背景 (Context)

`align-lab` 需实现“人声分离 + 歌词强制对齐 + 多轨可视化精修”。高质量人声分离（MDX-Net / BS-Roformer）与 TIFA 强制对齐依赖 PyTorch CUDA GPU 算力，无法在纯浏览器端流畅运行，且本项目前端需部署在 Vercel（静态托管），同时要兼顾演示现场笔记本离电场景与后续独立迁移复用需求。

## 2. 备选方案 (Alternatives)

| 对比维度               | 方案 A：纯浏览器 WASM/WebGPU             | 方案 B：前端重耦合单一全局对齐 API              | 方案 C：独立 Python GPU 引擎 + 前端可降级工作台（本决策）                                                         |
| :--------------------- | :--------------------------------------- | :---------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| **算力与准确率**       | 无法运行 BS-Roformer 与 TIFA，内存易溢出 | 可跑大模型，但跨端复用性差                      | `align_engine/` 零 Web 耦合，本地 RTX 4070 / 云端 / Colab 均可直接复用                                            |
| **Vercel 在线可用性**  | 依赖客户端硬件，低配设备卡死             | 无后端时页面报错不可用                          | 后端离线时前端自动降级为本地 25ms PCM 波形拖拽工作台，全流程不中断                                                |
| **8GB 显存安全与响应** | 不适用                                   | 多任务并发易 OOM，取消轮询仍占队列              | 单 GPU Worker 队列 + 阶段边界释放显存 + `POST /cancel` 秒级杀进程释放队列                                         |
| **复杂歌曲适配度**     | 差                                       | 单一全局 TIFA 在双语/长前奏/已有 LRC 场景易漂移 | 预处理剥离制作行与中文翻译（对齐后回填 `原文 / 翻译`），支持 `lrc_anchor` / `tifa_global` / `whisper_tifa` 三策略 |

## 3. 最终决定 (Decision)

1. **前后端解耦**：在 `align-backend/` 中以 `align_engine/`（核心管线）+ `server/`（FastAPI 异步队列与 Range 人声流）独立封装，前端 `src/modules/align-lab/` 通过 `alignApi.ts` 对接并支持动态配置服务地址。
2. **多策略与真取消**：支持 `POST /api/align/jobs/{jobId}/cancel` 中止子进程与 GPU 队列；支持 `inputMode`（`txt` / `lrc`）与 `alignStrategy`（`lrc_anchor` / `tifa_global` / `whisper_tifa`）；前端 `MultiTrackCanvas` 提供“对轴前 vs 对轴后”双轨对比、人声包络叠加与 5 项听感健康度标记。
3. **契约收敛**：对轴结果最终收敛为标准行级 LRC，通过 `updateSongLyrics` 写回全局 Store，不破坏全站单 `<audio>` 与成员 B 模块契约。

## 4. 影响与约束 (Consequences)

- **正面影响：** 既保证了 Vercel 静态部署零后端依赖的可靠性，又在连接本地 4070 或 Colab 穿透后解锁完整 GPU 推理能力。
- **需注意的约束：** 模型权重、缓存 WAV 与虚拟环境体积较大，必须通过 `.gitignore` 严格隔离在 `D:\build\` 或云盘，严禁提交到 Git 仓库。

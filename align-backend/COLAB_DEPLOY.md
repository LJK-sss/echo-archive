# EchoArchive Align Backend — Google Colab 部署与答辩指南

本指南用于在 Google Colab（Linux + **T4 GPU**）上一键拉起 `align-backend` FastAPI 服务与 Cloudflare Tunnel 公网 HTTPS 穿透，并将模型缓存持久化到 Google Drive，避免每次重启容器重新下载数 GB 权重。

---

## 一、首次准备：Google Drive 模型目录结构

请提前在你的 Google Drive 根目录（`MyDrive`）下创建文件夹 `echo-align-models`：

```text
MyDrive/
└── echo-align-models/
    ├── tifa/                         # 【必须手动上传】约 160 MB
    │   ├── config.yaml
    │   ├── model.pt
    │   ├── vocabulary.json
    │   ├── dictionaries/
    │   ├── assets/
    │   └── runtime/
    │       └── infer.py              # 及 runtime/ 下全部推理代码
    ├── faster-whisper-large-v3/      # 【首次启动自动下载】约 3.0 GB（含 model.bin）
    └── separator/                    # 【首次启动自动下载】Kim_Vocal_2.onnx（约 67 MB）
```

### 关于 TIFA 的说明（必须上传）

- Colab 容器无法访问你本机的 `D:\APP_Convenient\winui\backend\models\tifa`。
- 请直接把本机 `D:\APP_Convenient\winui\backend\models\tifa` **整个文件夹**压缩或直接拖拽上传到 Google Drive 的 `MyDrive/echo-align-models/tifa/`（总大小仅约 160 MB）。
- 上传后确保存在 `/content/drive/MyDrive/echo-align-models/tifa/runtime/infer.py` 和 `/content/drive/MyDrive/echo-align-models/tifa/model.pt`。
- `faster-whisper-large-v3` 和 `Kim_Vocal_2.onnx` **无需手动上传**：`colab_launch.py` 首次运行时会自动下载到 Google Drive 对应目录；后续重启 Colab 挂载 Drive 后即可秒读。

---

## 二、环境变量对照（Linux / Colab 自动适配）

`align_engine/config.py` 已针对 Linux/Colab 自动切换默认路径（Windows 本地开发默认路径保持不变），也可通过环境变量自定义：

| 环境变量              | Colab 默认值                                                         | 说明                                   |
| --------------------- | -------------------------------------------------------------------- | -------------------------------------- |
| `TIFA_ROOT`           | `/content/drive/MyDrive/echo-align-models/tifa`                      | TIFA 推理代码与 `model.pt` 根目录      |
| `SEPARATOR_MODEL_DIR` | `/content/drive/MyDrive/echo-align-models/separator`                 | `audio-separator` 人声分离模型缓存目录 |
| `WHISPER_MODEL_DIR`   | `/content/drive/MyDrive/echo-align-models/faster-whisper-large-v3`   | `faster-whisper-large-v3` 本地模型目录 |
| `ALIGN_CACHE_DIR`     | `/content/echo-align-cache`                                          | 转码与人声 WAV 临时缓存                |
| `ALIGN_UPLOAD_DIR`    | `/content/echo-align-uploads`                                        | 上传音频临时目录                       |
| `FFMPEG_BIN`          | 自动检测系统 `ffmpeg`（`shutil.which("ffmpeg")`）或 `imageio-ffmpeg` | FFmpeg 可执行文件路径                  |

---

## 三、以后每次答辩：一键启动命令

1. 打开 Google Colab，或直接上传打开本目录下的 [`colab_setup.ipynb`](./colab_setup.ipynb)。
2. 在菜单栏选择：**代码执行程序 (Runtime) -> 更改运行时类型 (Change runtime type) -> T4 GPU**。
3. 挂载 Google Drive 并进入项目目录后，**只需运行这一行命令**：

```python
%run align-backend/colab_launch.py
```

（若在终端或 `!` 命令中运行，先确保已挂载 Drive，再执行 `!python align-backend/colab_launch.py`。）

### 脚本会自动完成以下全部流程

1. 自动检查/安装 `requirements.txt` 缺失依赖与系统 `ffmpeg`。
2. 校验 Google Drive 中的 `tifa/`，并自动补齐缺失的 `faster-whisper-large-v3` 与 `Kim_Vocal_2.onnx` 到 Drive。
3. 在后台启动 `uvicorn server.app:app --host 127.0.0.1 --port 8765` 并等待 `/health` 返回 200。
4. 自动下载并启动 `cloudflared tunnel --url http://127.0.0.1:8765 --no-autoupdate`。
5. 在终端高亮打印出公网 HTTPS 地址：

```text
====================================================================
  🚀 公网 HTTPS 地址已就绪（复制到 Vercel 前端即可使用）
====================================================================
  公网地址 : https://xxxx-xxxx.trycloudflare.com
  健康检查 : https://xxxx-xxxx.trycloudflare.com/health
====================================================================
```

6. 复制该 `https://xxxx.trycloudflare.com` 地址，粘贴到 Vercel 部署的 EchoArchive 前端页面「对齐后端地址」配置中即可使用。

---

## 四、常用可选参数

```bash
# 指定自定义 Drive 模型目录
python align-backend/colab_launch.py --drive-dir /content/drive/MyDrive/my-models

# 若暂不需要 whisper_tifa 策略，跳过 ~3GB Whisper 模型下载
python align-backend/colab_launch.py --skip-whisper-download

# 强制重新安装 requirements.txt
python align-backend/colab_launch.py --install-deps
```

# EchoArchive Align Backend — 腾讯云 Cloud Studio 部署指南

本指南用于在 **腾讯云 Cloud Studio（Ubuntu Linux + GPU 工作空间）** 上一键部署并暴露 `align-backend` 服务。模型权重与虚拟环境均保存在工作空间持久化目录中，且已在根目录 `.gitignore` 中配置忽略，不会污染 Git 仓库。

---

## 一、持久化目录结构

`start_cloudstudio.sh` 会自动将所有缓存与模型指向 `align-backend/` 下的本地忽略目录：

```text
align-backend/
├── .venv/                       # 持久化 Python 虚拟环境（.gitignore 已忽略）
├── models/                      # 持久化模型目录（.gitignore 已忽略）
│   ├── tifa/                    # 【需手动上传】约 160 MB（含 runtime/infer.py 与 model.pt）
│   ├── faster-whisper-large-v3/ # 【首次自动下载】约 3.0 GB（默认走 hf-mirror.com 加速）
│   └── separator/               # 【首次自动下载】Kim_Vocal_2.onnx（约 67 MB）
├── cache/                       # 转码与人声 WAV 缓存（.gitignore 已忽略）
└── uploads/                     # 上传音频临时目录（.gitignore 已忽略）
```

> 首次准备：在 Cloud Studio 文件管理器中，将本地 `D:\APP_Convenient\winui\backend\models\tifa` 整个文件夹拖拽上传到 `align-backend/models/tifa/`。

---

## 二、一键启动命令

在 Cloud Studio 终端中进入项目根目录后运行：

```bash
chmod +x align-backend/start_cloudstudio.sh
./align-backend/start_cloudstudio.sh
```

脚本会自动完成：
1. 检查并安装系统 `ffmpeg`；
2. 创建/激活 `align-backend/.venv` 并安装 `requirements.txt` 依赖；
3. 检查 `tifa/`，并自动下载缺失的 `faster-whisper-large-v3` 与 `Kim_Vocal_2.onnx`；
4. 启动 `uvicorn server.app:app --host 0.0.0.0 --port 8765`。

---

## 三、在 Cloud Studio 中开启公网端口转发

1. 服务启动后，打开 Cloud Studio 界面右侧或底部的 **「端口（Ports）」** 面板；
2. 确认存在 **`8765`** 端口（若未自动识别，可手动添加 `8765`）；
3. 将 `8765` 端口的访问权限设置为 **「公开（Public）」**；
4. 复制面板中生成的 **`https://...`** 公网访问地址，粘贴到 Vercel 部署的 EchoArchive 前端页面「对齐后端地址」配置中即可使用（可先访问 `<你的公网地址>/health` 验证 GPU 与模型状态）。

---

## 四、可选环境变量

```bash
# 若暂不下载 ~3GB Whisper 模型，可先跳过：
SKIP_WHISPER_DOWNLOAD=1 ./align-backend/start_cloudstudio.sh

# 若需自定义端口或 HuggingFace 镜像：
ALIGN_PORT=8765 HF_ENDPOINT=https://hf-mirror.com ./align-backend/start_cloudstudio.sh
```

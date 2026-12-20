#!/usr/bin/env bash
# EchoArchive Align Backend — 腾讯云 Cloud Studio (Ubuntu + GPU) 一键部署与启动脚本
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$BACKEND_DIR"

# 1. 持久化目录配置（均已在仓库 .gitignore 中忽略，不会进入 Git）
export TIFA_ROOT="${TIFA_ROOT:-$BACKEND_DIR/models/tifa}"
export SEPARATOR_MODEL_DIR="${SEPARATOR_MODEL_DIR:-$BACKEND_DIR/models/separator}"
export WHISPER_MODEL_DIR="${WHISPER_MODEL_DIR:-$BACKEND_DIR/models/faster-whisper-large-v3}"
export ALIGN_CACHE_DIR="${ALIGN_CACHE_DIR:-$BACKEND_DIR/cache}"
export ALIGN_UPLOAD_DIR="${ALIGN_UPLOAD_DIR:-$BACKEND_DIR/uploads}"
export ALIGN_HOST="${ALIGN_HOST:-0.0.0.0}"
export ALIGN_PORT="${ALIGN_PORT:-8765}"

# 国内 Cloud Studio 环境默认使用 HF 镜像加速 Whisper 下载（可通过 HF_ENDPOINT 覆盖）
export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"

mkdir -p "$SEPARATOR_MODEL_DIR" "$WHISPER_MODEL_DIR" "$ALIGN_CACHE_DIR" "$ALIGN_UPLOAD_DIR"

echo "===================================================================="
echo "  EchoArchive Align Backend — Cloud Studio 一键部署"
echo "===================================================================="
echo "  BACKEND_DIR         : $BACKEND_DIR"
echo "  TIFA_ROOT           : $TIFA_ROOT"
echo "  SEPARATOR_MODEL_DIR : $SEPARATOR_MODEL_DIR"
echo "  WHISPER_MODEL_DIR   : $WHISPER_MODEL_DIR"
echo "  ALIGN_CACHE_DIR     : $ALIGN_CACHE_DIR"
echo "  LISTEN              : $ALIGN_HOST:$ALIGN_PORT"
echo "===================================================================="

# 2. 检查并安装系统 ffmpeg（若系统包管理器不可用，后续将自动使用 imageio-ffmpeg shim）
if command -v ffmpeg >/dev/null 2>&1; then
  echo "[FFmpeg] ✅ 已就绪: $(command -v ffmpeg)"
else
  echo "[FFmpeg] 未检测到系统 ffmpeg，正在尝试安装..."
  if command -v apt-get >/dev/null 2>&1; then
    if [ "$(id -u)" -eq 0 ]; then
      apt-get update -qq && apt-get install -y -qq ffmpeg || true
    elif command -v sudo >/dev/null 2>&1; then
      sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg || true
    fi
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q ffmpeg || true
  elif command -v yum >/dev/null 2>&1; then
    yum install -y -q ffmpeg || true
  fi

  if command -v ffmpeg >/dev/null 2>&1; then
    echo "[FFmpeg] ✅ 安装成功: $(command -v ffmpeg)"
  else
    echo "[FFmpeg] ⚠️ 系统源未安装 ffmpeg，将自动使用 imageio-ffmpeg 内置二进制。"
  fi
fi

# 3. 准备持久化虚拟环境（保留系统预装的 CUDA PyTorch）
VENV_DIR="$BACKEND_DIR/.venv"
if [ ! -d "$VENV_DIR" ]; then
  echo "[Python] 创建持久化虚拟环境: $VENV_DIR"
  python3 -m venv --system-site-packages "$VENV_DIR"
fi
# shellcheck disable=SC1091
source "$VENV_DIR/bin/activate"

# 若系统/虚拟环境中缺少 PyTorch，自动安装 CUDA 版本
if ! python -c "import torch" >/dev/null 2>&1; then
  echo "[PyTorch] 正在安装 PyTorch (CUDA 12.6)..."
  pip install -q torch torchaudio torchvision --index-url https://download.pytorch.org/whl/cu126
fi

# 检查核心依赖
if ! python -c "import fastapi, uvicorn, audio_separator, faster_whisper, textgrid, huggingface_hub" >/dev/null 2>&1; then
  echo "[Deps] 正在安装 requirements.txt 依赖..."
  pip install -q -r "$BACKEND_DIR/requirements.txt" huggingface_hub
  echo "[Deps] ✅ 依赖安装完成。"
else
  echo "[Deps] ✅ Python 依赖已就绪。"
fi

# 4. 检查 / 准备模型缓存
if [ -f "$TIFA_ROOT/runtime/infer.py" ] && [ -f "$TIFA_ROOT/model.pt" ]; then
  echo "[TIFA] ✅ 已就绪: $TIFA_ROOT"
else
  echo "[TIFA] ⚠️ 未在 $TIFA_ROOT 找到 runtime/infer.py 或 model.pt"
  echo "       请将本地 D:\\APP_Convenient\\winui\\backend\\models\\tifa 上传到："
  echo "       $TIFA_ROOT"
  echo "       （服务仍会先启动，但 /health 中 tifaReady 将为 false）"
fi

if [ -f "$WHISPER_MODEL_DIR/model.bin" ]; then
  echo "[Whisper] ✅ 已就绪: $WHISPER_MODEL_DIR"
elif [ "${SKIP_WHISPER_DOWNLOAD:-0}" = "1" ]; then
  echo "[Whisper] ⏭️ 已跳过下载（SKIP_WHISPER_DOWNLOAD=1）"
else
  echo "[Whisper] 首次运行，正在下载 Systran/faster-whisper-large-v3 到 $WHISPER_MODEL_DIR ..."
  python - <<'PY'
import os
from huggingface_hub import snapshot_download

snapshot_download(
    repo_id="Systran/faster-whisper-large-v3",
    local_dir=os.environ["WHISPER_MODEL_DIR"],
)
PY
  echo "[Whisper] ✅ 下载完成。"
fi

# 3.5 确保 ffmpeg（系统或 imageio-ffmpeg shim）在 PATH 中可用
FFMPEG_SHIM_PATH="$(python - <<'PY'
from align_engine.config import AlignConfig
print(AlignConfig().ensure_ffmpeg_on_path())
PY
)"
echo "[FFmpeg] ✅ 运行时路径: $FFMPEG_SHIM_PATH"
export PATH="$ALIGN_CACHE_DIR/bin:$PATH"

# 3.6 若已上传离线 UniDic 词典到 models/unidic/dicdir，自动链接到 unidic 包目录（防国内 AWS S3 下载失败）
if [ -d "$BACKEND_DIR/models/unidic/dicdir" ]; then
  python - <<'PY'
import os, pathlib, unidic

target = pathlib.Path(unidic.DICDIR)
src = pathlib.Path(os.environ["BACKEND_DIR"]) / "models" / "unidic" / "dicdir" if "BACKEND_DIR" in os.environ else pathlib.Path("models/unidic/dicdir").resolve()
if not (target / "sys.dic").is_file() and src.is_dir():
    if target.exists() or target.is_symlink():
        if target.is_symlink() or target.is_file():
            target.unlink()
        elif not any(target.iterdir()):
            target.rmdir()
    if not target.exists():
        target.symlink_to(src, target_is_directory=True)
        print(f"[UniDic] ✅ 已自动链接离线日语词典: {target} -> {src}")
PY
fi

FAST_MODEL="${SEP_MODEL_FAST:-Kim_Vocal_2.onnx}"
if [ -f "$SEPARATOR_MODEL_DIR/$FAST_MODEL" ]; then
  echo "[Separator] ✅ 已就绪: $SEPARATOR_MODEL_DIR/$FAST_MODEL"
else
  echo "[Separator] 正在预下载人声分离模型 $FAST_MODEL 到 $SEPARATOR_MODEL_DIR ..."
  python - <<'PY'
import os
from align_engine.config import AlignConfig
from audio_separator.separator import Separator

AlignConfig().ensure_ffmpeg_on_path()
sep = Separator(model_file_dir=os.environ["SEPARATOR_MODEL_DIR"])
sep.load_model(model_filename=os.environ.get("SEP_MODEL_FAST", "Kim_Vocal_2.onnx"))
PY
  echo "[Separator] ✅ 缓存完成。"
fi

echo ""
echo "===================================================================="
echo "  🚀 即将启动 FastAPI 服务 (http://$ALIGN_HOST:$ALIGN_PORT)"
echo "--------------------------------------------------------------------"
echo "  【重要提示】启动后请在 Cloud Studio 端口面板中："
echo "    1. 找到端口 $ALIGN_PORT"
echo "    2. 将访问权限设为「公开（Public）」"
echo "    3. 复制生成的 https://... 公网地址填入 Vercel 前端页面即可！"
echo "===================================================================="
echo ""

export PYTHONPATH="$BACKEND_DIR${PYTHONPATH:+:$PYTHONPATH}"
exec python -m uvicorn server.app:app --host "$ALIGN_HOST" --port "$ALIGN_PORT" --log-level info

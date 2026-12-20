#!/usr/bin/env python3
"""One-click Google Colab / Linux launcher for EchoArchive Align Backend + Cloudflare Tunnel.

Usage (in Google Colab after mounting Google Drive):
    %run align-backend/colab_launch.py
    # or:
    !python align-backend/colab_launch.py
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import platform
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

BACKEND_DIR = Path(__file__).resolve().parent
TRYCLOUDFLARE_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com", re.IGNORECASE)


def _banner(title: str) -> None:
    line = "=" * 68
    print(f"\n{line}\n  {title}\n{line}", flush=True)


def _in_colab() -> bool:
    return Path("/content").is_dir() and (
        "COLAB_RELEASE_TAG" in os.environ
        or "COLAB_GPU" in os.environ
        or importlib.util.find_spec("google.colab") is not None
    )


def _ensure_drive_mounted(drive_dir: Path) -> None:
    if not str(drive_dir).startswith("/content/drive"):
        return
    if Path("/content/drive/MyDrive").is_dir():
        print(f"[Drive] 已挂载 Google Drive: {drive_dir}", flush=True)
        return

    if importlib.util.find_spec("google.colab") is not None:
        try:
            from google.colab import drive  # type: ignore

            print("[Drive] 正在挂载 Google Drive (/content/drive)...", flush=True)
            drive.mount("/content/drive")
            return
        except Exception as exc:
            print(f"[Drive] 自动挂载失败: {exc}", file=sys.stderr, flush=True)

    print(
        "[Drive] 未检测到 /content/drive/MyDrive。\n"
        "        请先在 Colab 单元格运行：\n"
        "          from google.colab import drive; drive.mount('/content/drive')\n"
        "        或使用 --drive-dir 指定本地目录。",
        file=sys.stderr,
        flush=True,
    )
    sys.exit(1)


def _ensure_python_deps(force_install: bool = False, skip_install: bool = False) -> None:
    if skip_install:
        return
    required_mods = ("fastapi", "uvicorn", "audio_separator", "faster_whisper", "textgrid")
    missing = [m for m in required_mods if importlib.util.find_spec(m) is None]
    if not force_install and not missing:
        print("[Deps] Python 依赖已就绪。", flush=True)
        return

    req_file = BACKEND_DIR / "requirements.txt"
    print(
        f"[Deps] 正在安装依赖（缺失: {', '.join(missing) or '强制刷新'}）...",
        flush=True,
    )
    cmd = [
        sys.executable,
        "-m",
        "pip",
        "install",
        "-q",
        "-r",
        str(req_file),
        "huggingface_hub",
    ]
    subprocess.run(cmd, check=True)
    print("[Deps] Python 依赖安装完成。", flush=True)


def _ensure_ffmpeg() -> None:
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        print(f"[FFmpeg] 已就绪: {ffmpeg_bin}", flush=True)
        return

    if os.name != "nt" and shutil.which("apt-get"):
        print("[FFmpeg] 未检测到系统 ffmpeg，正在通过 apt-get 安装...", flush=True)
        subprocess.run(["apt-get", "update", "-qq"], check=False)
        subprocess.run(["apt-get", "install", "-y", "-qq", "ffmpeg"], check=False)
        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            print(f"[FFmpeg] 安装成功: {ffmpeg_bin}", flush=True)
            return

    print("[FFmpeg] 将回退使用 imageio-ffmpeg 内置二进制。", flush=True)


def _prepare_models(
    drive_dir: Path,
    skip_whisper_download: bool,
    skip_separator_download: bool,
) -> None:
    tifa_dir = Path(os.environ.get("TIFA_ROOT", str(drive_dir / "tifa")))
    sep_dir = Path(os.environ.get("SEPARATOR_MODEL_DIR", str(drive_dir / "separator")))
    whisper_dir = Path(
        os.environ.get("WHISPER_MODEL_DIR", str(drive_dir / "faster-whisper-large-v3"))
    )
    cache_dir = Path(
        os.environ.get(
            "ALIGN_CACHE_DIR",
            "/content/echo-align-cache" if Path("/content").is_dir() else "/tmp/echo-align-cache",
        )
    )
    upload_dir = Path(
        os.environ.get(
            "ALIGN_UPLOAD_DIR",
            "/content/echo-align-uploads" if Path("/content").is_dir() else "/tmp/echo-align-uploads",
        )
    )

    os.environ["TIFA_ROOT"] = str(tifa_dir)
    os.environ["SEPARATOR_MODEL_DIR"] = str(sep_dir)
    os.environ["WHISPER_MODEL_DIR"] = str(whisper_dir)
    os.environ["ALIGN_CACHE_DIR"] = str(cache_dir)
    os.environ["ALIGN_UPLOAD_DIR"] = str(upload_dir)

    sep_dir.mkdir(parents=True, exist_ok=True)
    whisper_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)
    upload_dir.mkdir(parents=True, exist_ok=True)

    # 1. TIFA check
    tifa_infer = tifa_dir / "runtime" / "infer.py"
    tifa_model = tifa_dir / "model.pt"
    if tifa_infer.is_file() and tifa_model.is_file():
        print(f"[TIFA] ✅ 已就绪 (Drive 缓存命中): {tifa_dir}", flush=True)
    else:
        print(
            f"[TIFA] ⚠️ 未在 {tifa_dir} 找到 TIFA 推理脚本或权重。\n"
            "       请将本地 D:\\APP_Convenient\\winui\\backend\\models\\tifa 整个文件夹\n"
            f"       上传到 Google Drive 的 {tifa_dir}（约 160 MB，含 runtime/infer.py 与 model.pt）。\n"
            "       当前仍会启动服务（/health 将显示 tifaReady: false）。",
            flush=True,
        )

    # 2. Whisper check / download to Drive
    if (whisper_dir / "model.bin").is_file():
        print(f"[Whisper] ✅ 已就绪 (Drive 缓存命中): {whisper_dir}", flush=True)
    elif skip_whisper_download:
        print(f"[Whisper] ⏭️ 跳过下载，当前未就绪: {whisper_dir}", flush=True)
    else:
        print(
            f"[Whisper] 首次运行，正在下载 Systran/faster-whisper-large-v3 到 {whisper_dir}...\n"
            "          （下载后将持久化在 Google Drive，下次重启秒读）",
            flush=True,
        )
        try:
            from huggingface_hub import snapshot_download  # type: ignore

            snapshot_download(
                repo_id="Systran/faster-whisper-large-v3",
                local_dir=str(whisper_dir),
            )
            print(f"[Whisper] ✅ 下载完成: {whisper_dir}", flush=True)
        except Exception as exc:
            print(
                f"[Whisper] ⚠️ 自动下载失败: {exc}\n"
                "          服务仍可启动（可使用 tifa_global / lrc_anchor 策略）。",
                file=sys.stderr,
                flush=True,
            )

    # 3. Audio-Separator check / pre-download Kim_Vocal_2.onnx to Drive
    fast_model = os.environ.get("SEP_MODEL_FAST", "Kim_Vocal_2.onnx")
    if (sep_dir / fast_model).is_file():
        print(f"[Separator] ✅ 已就绪 (Drive 缓存命中): {sep_dir / fast_model}", flush=True)
    elif skip_separator_download:
        print(f"[Separator] ⏭️ 跳过预下载，首次分离时将自动下载到 {sep_dir}", flush=True)
    else:
        print(f"[Separator] 正在预下载人声分离模型 {fast_model} 到 {sep_dir}...", flush=True)
        try:
            from audio_separator.separator import Separator  # type: ignore

            sep = Separator(model_file_dir=str(sep_dir))
            sep.load_model(model_filename=fast_model)
            del sep
            print(f"[Separator] ✅ 模型已缓存: {sep_dir / fast_model}", flush=True)
        except Exception as exc:
            print(
                f"[Separator] ⚠️ 预下载失败（首次任务时会自动重试）: {exc}",
                file=sys.stderr,
                flush=True,
            )


def _ensure_cloudflared() -> str:
    existing = shutil.which("cloudflared")
    if existing:
        print(f"[Tunnel] 使用系统 cloudflared: {existing}", flush=True)
        return existing

    if os.name == "nt":
        raise FileNotFoundError(
            "Windows 环境请先安装 cloudflared（winget install Cloudflare.cloudflared）并加入 PATH。"
        )

    target = Path("/tmp/cloudflared")
    if target.is_file() and os.access(target, os.X_OK):
        print(f"[Tunnel] 使用缓存 cloudflared: {target}", flush=True)
        return str(target)

    machine = platform.machine().lower()
    arch = "arm64" if ("arm64" in machine or "aarch64" in machine) else "amd64"
    url = f"https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-{arch}"
    print(f"[Tunnel] 正在下载 cloudflared ({arch})...", flush=True)
    urllib.request.urlretrieve(url, str(target))
    target.chmod(0o755)
    print(f"[Tunnel] ✅ 下载完成: {target}", flush=True)
    return str(target)


def _wait_for_health(host: str, port: int, proc: subprocess.Popen[str], timeout_sec: float = 90.0) -> dict:
    url = f"http://{host}:{port}/health"
    deadline = time.monotonic() + timeout_sec
    last_err: Optional[Exception] = None
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"uvicorn 进程提前退出 (code={proc.returncode})")
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if resp.status == 200:
                    return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
        time.sleep(0.5)
    raise TimeoutError(f"等待 {url} 就绪超时 ({timeout_sec}s): {last_err}")


def _stream_output(proc: subprocess.Popen[str], prefix: str, on_line=None) -> threading.Thread:
    def _worker() -> None:
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.rstrip("\r\n")
            if on_line is not None:
                on_line(line)
            print(f"[{prefix}] {line}", flush=True)

    t = threading.Thread(target=_worker, daemon=True)
    t.start()
    return t


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    default_drive = (
        "/content/drive/MyDrive/echo-align-models"
        if Path("/content").is_dir()
        else str(Path.home() / ".cache" / "echo-align" / "models")
    )
    parser = argparse.ArgumentParser(
        description="One-click Colab/Linux launcher for EchoArchive Align Backend + Cloudflare Tunnel."
    )
    parser.add_argument(
        "--drive-dir",
        default=os.environ.get("ECHO_ALIGN_MODELS_DIR", default_drive),
        help="Persistent model cache directory (default: /content/drive/MyDrive/echo-align-models on Colab).",
    )
    parser.add_argument("--host", default=os.environ.get("ALIGN_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("ALIGN_PORT", "8765")))
    parser.add_argument("--install-deps", action="store_true", help="Force pip install -r requirements.txt.")
    parser.add_argument("--skip-install", action="store_true", help="Skip dependency check/install.")
    parser.add_argument("--skip-whisper-download", action="store_true", help="Do not auto-download Whisper model.")
    parser.add_argument("--skip-separator-download", action="store_true", help="Do not pre-download Kim_Vocal_2.")
    parser.add_argument(
        "--tunnel-protocol",
        default=os.environ.get("CLOUDFLARED_PROTOCOL", "http2"),
        choices=("auto", "quic", "http2"),
        help="cloudflared transport protocol (default: http2 to avoid UDP/QUIC stalls on Colab).",
    )
    return parser.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> None:
    args = parse_args(argv)
    drive_dir = Path(args.drive_dir)

    _banner("EchoArchive Align Backend — Colab 一键启动")
    if _in_colab():
        _ensure_drive_mounted(drive_dir)

    _ensure_python_deps(force_install=args.install_deps, skip_install=args.skip_install)
    _ensure_ffmpeg()
    _prepare_models(
        drive_dir=drive_dir,
        skip_whisper_download=args.skip_whisper_download,
        skip_separator_download=args.skip_separator_download,
    )
    cloudflared_bin = _ensure_cloudflared()

    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    existing_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        f"{BACKEND_DIR}{os.pathsep}{existing_pp}" if existing_pp else str(BACKEND_DIR)
    )

    uvicorn_cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "server.app:app",
        "--host",
        args.host,
        "--port",
        str(args.port),
        "--log-level",
        "info",
    ]
    print(f"\n[Server] 启动 FastAPI: {' '.join(uvicorn_cmd)}", flush=True)
    uvicorn_proc = subprocess.Popen(
        uvicorn_cmd,
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    _stream_output(uvicorn_proc, "uvicorn")

    tunnel_proc: Optional[subprocess.Popen[str]] = None

    def _cleanup(*_args) -> None:
        for proc in (tunnel_proc, uvicorn_proc):
            if proc is not None and proc.poll() is None:
                proc.terminate()
        for proc in (tunnel_proc, uvicorn_proc):
            if proc is not None and proc.poll() is None:
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()

    if threading.current_thread() is threading.main_thread():
        signal.signal(signal.SIGTERM, lambda *_a: (_cleanup(), sys.exit(0)))

    try:
        health = _wait_for_health(args.host, args.port, uvicorn_proc)
        gpu = health.get("gpu") or {}
        print(
            f"[Server] ✅ /health 就绪 | GPU={gpu.get('name') or 'CPU'} | "
            f"tifaReady={health.get('tifaReady')} | "
            f"whisperReady={health.get('whisperReady')} | "
            f"ffmpegReady={health.get('ffmpegReady')}",
            flush=True,
        )

        tunnel_cmd = [
            cloudflared_bin,
            "tunnel",
            "--url",
            f"http://{args.host}:{args.port}",
            "--protocol",
            args.tunnel_protocol,
            "--no-autoupdate",
        ]
        print(f"[Tunnel] 启动 Cloudflare Tunnel: {' '.join(tunnel_cmd)}", flush=True)
        tunnel_proc = subprocess.Popen(
            tunnel_cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )

        public_url_holder: dict[str, Optional[str]] = {"url": None}

        def _on_tunnel_line(line: str) -> None:
            if public_url_holder["url"] is None:
                match = TRYCLOUDFLARE_RE.search(line)
                if match:
                    url = match.group(0)
                    public_url_holder["url"] = url
                    _banner("🚀 公网 HTTPS 地址已就绪（复制到 Vercel 前端即可使用）")
                    print(f"  公网地址 : {url}", flush=True)
                    print(f"  健康检查 : {url}/health", flush=True)
                    print("=" * 68 + "\n", flush=True)
            elif "precheck complete" in line:
                url = public_url_holder["url"]
                _banner("🚀 公网 HTTPS 地址已就绪（复制到 Vercel 前端即可使用）")
                print(f"  公网地址 : {url}", flush=True)
                print(f"  健康检查 : {url}/health", flush=True)
                print("=" * 68 + "\n", flush=True)

        _stream_output(tunnel_proc, "tunnel", on_line=_on_tunnel_line)

        while True:
            if uvicorn_proc.poll() is not None:
                raise RuntimeError(f"uvicorn 已停止 (code={uvicorn_proc.returncode})")
            if tunnel_proc.poll() is not None:
                raise RuntimeError(f"cloudflared 已停止 (code={tunnel_proc.returncode})")
            time.sleep(1.0)
    except KeyboardInterrupt:
        print("\n[Shutdown] 收到中断信号，正在关闭服务与隧道...", flush=True)
    finally:
        _cleanup()


if __name__ == "__main__":
    main()

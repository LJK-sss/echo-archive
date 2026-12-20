"""FastAPI server exposing async audio alignment jobs, cancellation, and Range-enabled vocals streaming."""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any, Dict, Iterator, Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from align_engine.config import (
    ALIGN_STRATEGIES,
    INPUT_MODES,
    PRESET_MODELS,
    SUPPORTED_LANGUAGES,
    AlignConfig,
)
from server.jobs import JobManager

CACHE_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
RANGE_HEADER_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK_SIZE = 256 * 1024

config = AlignConfig()
config.ensure_dirs()
job_manager = JobManager(config)

app = FastAPI(
    title="EchoArchive Align Backend",
    version="1.2.0",
    description=(
        "Standalone local GPU vocal separation (audio-separator) + "
        "LRC/Whisper anchoring + TIFA forced alignment service."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
)


def _gpu_info() -> Dict[str, Any]:
    info: Dict[str, Any] = {
        "available": False,
        "name": None,
        "totalVramMb": None,
        "freeVramMb": None,
        "allocatedVramMb": None,
        "cudaVersion": None,
        "torchVersion": None,
    }
    try:
        import torch

        info["torchVersion"] = torch.__version__
        info["cudaVersion"] = torch.version.cuda
        if torch.cuda.is_available():
            info["available"] = True
            info["name"] = torch.cuda.get_device_name(0)
            free_b, total_b = torch.cuda.mem_get_info(0)
            info["totalVramMb"] = round(total_b / (1024 * 1024), 1)
            info["freeVramMb"] = round(free_b / (1024 * 1024), 1)
            info["allocatedVramMb"] = round(torch.cuda.memory_allocated(0) / (1024 * 1024), 1)
    except Exception:
        pass
    return info


@app.get("/health")
def health_check() -> Dict[str, Any]:
    return {
        "status": "ok",
        "gpu": _gpu_info(),
        "ffmpegReady": Path(config.ffmpeg_bin).is_file(),
        "tifaReady": config.tifa_infer_script.is_file() and config.tifa_model_path.is_file(),
        "whisperReady": config.whisper_ready,
        "strategies": config.available_strategies(),
        "inputModes": list(INPUT_MODES),
        "presets": {
            key: {
                "label": meta["label"],
                "modelFilename": meta["model_filename"],
                "description": meta["description"],
            }
            for key, meta in PRESET_MODELS.items()
        },
        "languages": list(SUPPORTED_LANGUAGES.keys()),
    }


@app.post("/api/align/jobs", status_code=status.HTTP_202_ACCEPTED)
async def create_align_job(
    audio: UploadFile = File(...),
    lyrics: str = Form(...),
    separateVocals: bool = Form(True),
    preset: str = Form("fast"),
    language: str = Form("zh"),
    offsetSec: float = Form(0.0),
    stripBilingual: bool = Form(True),
    inputMode: str = Form("txt"),
    alignStrategy: str = Form("tifa_global"),
    refineFromLine: Optional[int] = Form(None),
) -> Dict[str, Any]:
    if preset not in PRESET_MODELS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的预设 '{preset}'，可选: {list(PRESET_MODELS.keys())}",
        )
    if language not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的语种 '{language}'，可选: {list(SUPPORTED_LANGUAGES.keys())}",
        )
    if inputMode not in INPUT_MODES:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的输入模式 '{inputMode}'，可选: {list(INPUT_MODES)}",
        )
    if alignStrategy not in ALIGN_STRATEGIES:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的对齐策略 '{alignStrategy}'，可选: {list(ALIGN_STRATEGIES)}",
        )
    if alignStrategy == "whisper_tifa" and not config.whisper_ready:
        raise HTTPException(
            status_code=400,
            detail=f"本地 Whisper 模型未就绪（检查 faster-whisper 安装与路径: {config.whisper_model_dir}）",
        )
    if offsetSec < 0.0:
        raise HTTPException(status_code=400, detail="offsetSec 不能为负数")
    if refineFromLine is not None and refineFromLine < 1:
        raise HTTPException(status_code=400, detail="refineFromLine 必须为 >= 1 的行号（1-based）")
    if not lyrics.strip():
        raise HTTPException(status_code=400, detail="lyrics 不能为空")

    suffix = Path(audio.filename or "upload.audio").suffix.lower()
    if not suffix or len(suffix) > 10:
        suffix = ".audio"

    config.ensure_dirs()
    upload_path = config.upload_dir / f"up_{uuid.uuid4().hex[:12]}{suffix}"
    try:
        with upload_path.open("wb") as out_f:
            while True:
                chunk = await audio.read(1024 * 1024)
                if not chunk:
                    break
                out_f.write(chunk)
    finally:
        await audio.close()

    if upload_path.stat().st_size == 0:
        upload_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="上传的音频文件为空")

    job = job_manager.submit(
        upload_path=upload_path,
        lyrics_text=lyrics,
        separate_vocals=separateVocals,
        preset=preset,
        language=language,
        offset_sec=offsetSec,
        strip_bilingual=stripBilingual,
        input_mode=inputMode,
        align_strategy=alignStrategy,
        refine_from_line=refineFromLine,
    )
    return {
        "jobId": job.jobId,
        "status": job.status,
        "progress": job.progress,
        "message": job.message,
    }


@app.get("/api/align/jobs/{job_id}")
def get_align_job(job_id: str) -> Dict[str, Any]:
    job = job_manager.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"未找到任务: {job_id}")
    return job


@app.post("/api/align/jobs/{job_id}/cancel")
def cancel_align_job(job_id: str) -> Dict[str, Any]:
    job = job_manager.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"未找到任务: {job_id}")
    return job


def _iter_file_range(path: Path, start: int, end: int) -> Iterator[bytes]:
    remaining = end - start + 1
    with path.open("rb") as f:
        f.seek(start)
        while remaining > 0:
            chunk = f.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


@app.get("/api/align/vocals/{cache_key}.wav")
def stream_vocals_wav(cache_key: str, request: Request) -> StreamingResponse:
    if not CACHE_KEY_RE.match(cache_key):
        raise HTTPException(status_code=400, detail="非法的 cacheKey")

    wav_path = config.vocals_cache_dir / f"{cache_key}.wav"
    if not wav_path.is_file():
        raise HTTPException(status_code=404, detail="未找到对应的人声缓存文件")

    file_size = wav_path.stat().st_size
    range_header: Optional[str] = request.headers.get("range")

    if range_header:
        m = RANGE_HEADER_RE.match(range_header.strip())
        if not m:
            raise HTTPException(status_code=416, detail="无效的 Range 请求头")
        start_s, end_s = m.group(1), m.group(2)
        if start_s == "" and end_s != "":
            suffix_len = int(end_s)
            start = max(0, file_size - suffix_len)
            end = file_size - 1
        else:
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1

        if start >= file_size or end < start:
            raise HTTPException(status_code=416, detail="Range 超出文件范围")
        end = min(end, file_size - 1)
        content_len = end - start + 1

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_len),
            "Cache-Control": "public, max-age=3600",
        }
        return StreamingResponse(
            _iter_file_range(wav_path, start, end),
            status_code=206,
            media_type="audio/wav",
            headers=headers,
        )

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
        "Cache-Control": "public, max-age=3600",
    }
    return StreamingResponse(
        _iter_file_range(wav_path, 0, file_size - 1),
        status_code=200,
        media_type="audio/wav",
        headers=headers,
    )

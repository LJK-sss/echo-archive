"""Thread-safe single-GPU-worker job queue, state machine, and true cancellation."""

from __future__ import annotations

import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, Optional

from align_engine.config import AlignConfig
from align_engine.pipeline import (
    CancellationToken,
    JobCancelledError,
    _clear_cuda_cache,
    run_alignment_pipeline,
)

TERMINAL_STATUSES = {"completed", "failed", "cancelled"}


@dataclass
class AlignJob:
    jobId: str
    status: str = "queued"
    progress: int = 0
    message: str = "任务已进入队列，等待 GPU 资源..."
    createdAt: float = field(default_factory=time.time)
    startedAt: Optional[float] = None
    finishedAt: Optional[float] = None
    updatedAt: float = field(default_factory=time.time)
    error: Optional[str] = None
    result: Optional[Dict[str, Any]] = None
    cancel_token: CancellationToken = field(default_factory=CancellationToken, repr=False)

    def to_dict(self) -> Dict[str, Any]:
        now = time.time()
        if self.startedAt is None:
            elapsed = 0.0
        elif self.finishedAt is not None:
            elapsed = self.finishedAt - self.startedAt
        else:
            elapsed = now - self.startedAt

        payload: Dict[str, Any] = {
            "jobId": self.jobId,
            "status": self.status,
            "progress": self.progress,
            "message": self.message,
            "createdAt": round(self.createdAt, 3),
            "updatedAt": round(self.updatedAt, 3),
            "elapsedSec": round(max(0.0, elapsed), 3),
        }
        if self.error is not None:
            payload["error"] = self.error
        if self.result is not None:
            payload["result"] = self.result
        return payload


class JobManager:
    """Single-worker queue so 8GB RTX 4070 never runs two GPU models simultaneously."""

    def __init__(self, config: AlignConfig) -> None:
        self.config = config
        self._lock = threading.Lock()
        self._jobs: Dict[str, AlignJob] = {}
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="align-gpu-worker")

    def submit(
        self,
        *,
        upload_path: Path,
        lyrics_text: str,
        separate_vocals: bool,
        preset: str,
        language: str,
        offset_sec: float,
        strip_bilingual: bool = True,
        input_mode: str = "txt",
        align_strategy: str = "tifa_global",
        refine_from_line: Optional[int] = None,
    ) -> AlignJob:
        job_id = uuid.uuid4().hex[:12]
        job = AlignJob(jobId=job_id)
        with self._lock:
            self._jobs[job_id] = job

        self._executor.submit(
            self._run_job,
            job_id,
            upload_path,
            lyrics_text,
            separate_vocals,
            preset,
            language,
            offset_sec,
            strip_bilingual,
            input_mode,
            align_strategy,
            refine_from_line,
        )
        return job

    def get(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.to_dict() if job is not None else None

    def cancel(self, job_id: str) -> Optional[Dict[str, Any]]:
        """Immediately cancel a queued or running job and kill any active child process."""
        token: Optional[CancellationToken] = None
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            if job.status in TERMINAL_STATUSES:
                return job.to_dict()

            now = time.time()
            was_queued = job.status == "queued"
            job.status = "cancelled"
            job.message = (
                "任务已在队列中取消"
                if was_queued
                else "任务已取消，正在中断推理子进程并释放 GPU 显存..."
            )
            job.finishedAt = now
            job.updatedAt = now
            token = job.cancel_token
            snapshot = job.to_dict()

        if token is not None:
            token.cancel()
        return snapshot

    def _update(
        self,
        job_id: str,
        *,
        status: Optional[str] = None,
        progress: Optional[int] = None,
        message: Optional[str] = None,
        error: Optional[str] = None,
        result: Optional[Dict[str, Any]] = None,
        started: bool = False,
        finished: bool = False,
        allow_overwrite_cancelled: bool = False,
    ) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return
            if job.status == "cancelled" and not allow_overwrite_cancelled:
                return
            now = time.time()
            if started and job.startedAt is None:
                job.startedAt = now
            if status is not None:
                job.status = status
            if progress is not None:
                job.progress = progress
            if message is not None:
                job.message = message
            if error is not None:
                job.error = error
            if result is not None:
                job.result = result
            if finished and job.finishedAt is None:
                job.finishedAt = now
            job.updatedAt = now

    def _run_job(
        self,
        job_id: str,
        upload_path: Path,
        lyrics_text: str,
        separate_vocals: bool,
        preset: str,
        language: str,
        offset_sec: float,
        strip_bilingual: bool = True,
        input_mode: str = "txt",
        align_strategy: str = "tifa_global",
        refine_from_line: Optional[int] = None,
    ) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return
            cancel_token = job.cancel_token
            if job.status == "cancelled" or cancel_token.is_cancelled:
                # Skip immediately without touching GPU
                try:
                    if upload_path.is_file():
                        upload_path.unlink()
                except Exception:
                    pass
                return

        self._update(
            job_id,
            status="transcoding",
            progress=5,
            message="已分配 GPU 工作线程，准备开始处理...",
            started=True,
        )

        def on_progress(stage: str, progress: int, message: str) -> None:
            if cancel_token.is_cancelled:
                return
            mapped_stage = "postprocessing" if stage == "completed" else stage
            mapped_prog = 98 if stage == "completed" else progress
            self._update(job_id, status=mapped_stage, progress=mapped_prog, message=message)

        try:
            align_result = run_alignment_pipeline(
                upload_path,
                lyrics_text,
                separate_vocals=separate_vocals,
                preset=preset,
                language=language,
                offset_sec=offset_sec,
                strip_bilingual=strip_bilingual,
                input_mode=input_mode,
                align_strategy=align_strategy,
                refine_from_line=refine_from_line,
                config=self.config,
                progress_callback=on_progress,
                cancel_token=cancel_token,
            )
            if cancel_token.is_cancelled:
                raise JobCancelledError("任务在收尾阶段被取消")

            self._update(
                job_id,
                status="completed",
                progress=100,
                message="对齐完成",
                result=align_result.to_api_dict(),
                finished=True,
            )
        except JobCancelledError:
            _clear_cuda_cache()
            self._update(
                job_id,
                status="cancelled",
                message="任务已取消并释放 GPU 显存与队列锁",
                finished=True,
                allow_overwrite_cancelled=True,
            )
        except Exception as exc:
            if cancel_token.is_cancelled:
                _clear_cuda_cache()
                self._update(
                    job_id,
                    status="cancelled",
                    message="任务已取消并释放 GPU 显存与队列锁",
                    finished=True,
                    allow_overwrite_cancelled=True,
                )
            else:
                detail = f"{type(exc).__name__}: {exc}"
                traceback.print_exc()
                self._update(
                    job_id,
                    status="failed",
                    message="对齐任务失败",
                    error=detail,
                    finished=True,
                )
        finally:
            try:
                if upload_path.is_file():
                    upload_path.unlink()
            except Exception:
                pass

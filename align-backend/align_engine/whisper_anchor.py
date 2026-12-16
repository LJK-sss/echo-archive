"""Local faster-whisper-large-v3 coarse anchoring & lyrics-vs-audio mismatch screening."""

from __future__ import annotations

import difflib
import gc
import math
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, List, Optional, Tuple

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

from .config import AlignConfig
from .health import PreparedLyricLine

NORM_CHAR_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\u3400-\u4dbf\uac00-\ud7afA-Za-z0-9]+")
KANA_RE = re.compile(r"[\u3040-\u30ff]")
HAN_RE = re.compile(r"[\u4e00-\u9fff]")
LATIN_RE = re.compile(r"[A-Za-z]")


@dataclass
class WhisperSegment:
    start: float
    end: float
    text: str


@dataclass
class WhisperAnchorOutput:
    segments: List[WhisperSegment]
    anchorStarts: List[Optional[float]]
    anchorEnds: List[Optional[float]]
    overlapRatio: float
    matchedLineCount: int
    mismatchReason: Optional[str]
    detectedLanguage: Optional[str]
    vramPeakMb: Optional[float]


def _norm_text(text: str) -> str:
    return "".join(NORM_CHAR_RE.findall(text)).lower()


def _resolve_whisper_language(language: str, prepared_lines: List[PreparedLyricLine]) -> Optional[str]:
    sung_joined = " ".join(pl.sungText for pl in prepared_lines)
    if language == "ja" or KANA_RE.search(sung_joined):
        return "ja"
    if language == "yue":
        return "yue"
    if not HAN_RE.search(sung_joined) and len(LATIN_RE.findall(sung_joined)) >= 10:
        return "en"
    if language == "zh+en":
        return None
    if language == "zh":
        return "zh"
    return None


def _clear_cuda() -> Optional[float]:
    peak_mb: Optional[float] = None
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            peak_mb = torch.cuda.max_memory_allocated() / (1024.0 * 1024.0)
            torch.cuda.synchronize()
            torch.cuda.empty_cache()
            if hasattr(torch.cuda, "ipc_collect"):
                torch.cuda.ipc_collect()
            torch.cuda.reset_peak_memory_stats()
    except Exception:
        pass
    gc.collect()
    return peak_mb


def _ensure_cuda_dlls() -> None:
    if os.name != "nt":
        return
    try:
        import torch

        torch_lib = Path(torch.__file__).resolve().parent / "lib"
        if torch_lib.is_dir():
            lib_str = str(torch_lib)
            cur_path = os.environ.get("PATH", "")
            if lib_str not in cur_path.split(os.pathsep):
                os.environ["PATH"] = lib_str + os.pathsep + cur_path
            if hasattr(os, "add_dll_directory"):
                os.add_dll_directory(lib_str)
    except Exception:
        pass


def _compute_overlap_and_anchors(
    prepared_lines: List[PreparedLyricLine],
    segments: List[WhisperSegment],
    duration_sec: float,
    offset_sec: float,
) -> Tuple[List[Optional[float]], List[Optional[float]], float, int, Optional[str]]:
    """
    Align Whisper segments to lyric lines using monotonic character-level SequenceMatcher.
    Returns (anchor_starts, anchor_ends, overlap_ratio, matched_line_count, mismatch_reason).
    """
    n_lines = len(prepared_lines)
    if not segments:
        return (
            [None] * n_lines,
            [None] * n_lines,
            0.0,
            0,
            "Whisper 未在人声轨道中检测到有效语音段落，请检查音频或尝试关闭人声分离",
        )

    # Build character stream + per-character interpolated timestamp from Whisper segments
    w_chars_list: List[str] = []
    w_times: List[float] = []
    for seg in segments:
        norm = _norm_text(seg.text)
        if not norm:
            continue
        seg_start = max(offset_sec, seg.start)
        seg_end = max(seg_start + 0.05, min(duration_sec, seg.end))
        seg_len = len(norm)
        for idx, ch in enumerate(norm):
            frac = (idx + 0.5) / seg_len
            w_chars_list.append(ch)
            w_times.append(seg_start + frac * (seg_end - seg_start))

    w_str = "".join(w_chars_list)
    if not w_str:
        return (
            [None] * n_lines,
            [None] * n_lines,
            0.0,
            0,
            "Whisper 转写结果为空，无法生成语音锚点",
        )

    # Build lyric character stream with line boundary spans
    l_chars_list: List[str] = []
    line_spans: List[Tuple[int, int]] = []
    for pl in prepared_lines:
        norm = _norm_text(pl.sungText)
        s_idx = len(l_chars_list)
        l_chars_list.extend(norm)
        e_idx = len(l_chars_list)
        line_spans.append((s_idx, e_idx))

    l_str = "".join(l_chars_list)
    if not l_str:
        return [None] * n_lines, [None] * n_lines, 0.0, 0, None

    # Monotonic global alignment via SequenceMatcher
    matcher = difflib.SequenceMatcher(None, l_str, w_str, autojunk=False)
    blocks = matcher.get_matching_blocks()

    # Map each lyric char index -> matched whisper timestamp (if matched)
    l_matched_time: List[Optional[float]] = [None] * len(l_str)
    matched_chars = 0
    for blk in blocks:
        if blk.size <= 0:
            continue
        matched_chars += blk.size
        for k in range(blk.size):
            l_matched_time[blk.a + k] = w_times[blk.b + k]

    # Also compute bag-of-trigrams/unigrams overlap so repeated choruses or reordered transcriptions
    # aren't unfairly penalized by strict global monotonicity
    seq_ratio = matched_chars / max(1, len(l_str))
    is_latin = len(LATIN_RE.findall(l_str)) > len(l_str) * 0.6
    if is_latin:
        l_words = [w.lower() for w in re.findall(r"[A-Za-z0-9']+", " ".join(pl.sungText for pl in prepared_lines)) if len(w) >= 2]
        w_words_set = {w.lower() for w in re.findall(r"[A-Za-z0-9']+", " ".join(s.text for s in segments)) if len(w) >= 2}
        bag_ratio = (sum(1 for w in l_words if w in w_words_set) / max(1, len(l_words))) if l_words else seq_ratio
    else:
        w_char_set = set(w_str)
        bag_ratio = sum(1 for ch in l_str if ch in w_char_set) / max(1, len(l_str))

    overlap_ratio = max(seq_ratio, bag_ratio * 0.7)

    # Derive per-line coarse anchor start & end from matched chars
    anchor_starts: List[Optional[float]] = [None] * n_lines
    anchor_ends: List[Optional[float]] = [None] * n_lines
    matched_line_count = 0

    for i, (s_idx, e_idx) in enumerate(line_spans):
        if e_idx <= s_idx:
            continue
        hits = [(pos, l_matched_time[pos]) for pos in range(s_idx, e_idx) if l_matched_time[pos] is not None]
        if not hits:
            continue
        matched_line_count += 1
        first_pos, first_t = hits[0]
        last_pos, last_t = hits[-1]
        assert first_t is not None and last_t is not None
        # Gently extrapolate to line edges if first/last few chars weren't matched
        lead_chars = first_pos - s_idx
        tail_chars = (e_idx - 1) - last_pos
        sec_per_char = 0.08 if is_latin else 0.22
        est_start = max(offset_sec, first_t - min(2.0, lead_chars * sec_per_char))
        est_end = min(duration_sec, max(est_start + 0.3, last_t + min(2.0, tail_chars * sec_per_char)))
        anchor_starts[i] = est_start
        anchor_ends[i] = est_end

    # Screen for wrong song / severe lyrics mismatch
    mismatch_reason: Optional[str] = None
    min_thresh = 0.14 if is_latin else 0.11
    if len(w_str) >= 20 and len(l_str) >= 20 and overlap_ratio < min_thresh:
        mismatch_reason = (
            f"Whisper 语音识别内容与输入歌词重合度极低（{overlap_ratio:.1%}），"
            "疑似词曲不匹配、错歌或歌词版本严重不符"
        )

    return anchor_starts, anchor_ends, overlap_ratio, matched_line_count, mismatch_reason


def _load_audio_16k_mono(vocals_wav: Path, offset_sec: float = 0.0) -> np.ndarray:
    """Load PCM WAV via soundfile and resample to 16kHz mono float32 (bypasses PyAV)."""
    with sf.SoundFile(str(vocals_wav)) as f_in:
        sr = int(f_in.samplerate)
        start_frame = min(len(f_in), max(0, int(round(offset_sec * sr))))
        f_in.seek(start_frame)
        data = f_in.read(dtype="float32")
    if data.ndim == 2:
        data = data.mean(axis=1)
    if sr != 16000 and len(data) > 0:
        g = math.gcd(16000, sr)
        data = resample_poly(data, 16000 // g, sr // g).astype(np.float32, copy=False)
    return np.ascontiguousarray(data, dtype=np.float32)


def run_whisper_anchoring(
    vocals_wav: Path,
    prepared_lines: List[PreparedLyricLine],
    language: str,
    offset_sec: float,
    duration_sec: float,
    config: AlignConfig,
    *,
    cancel_check: Optional[Callable[[str], None]] = None,
    progress_callback: Optional[Callable[[str, int, str], None]] = None,
) -> WhisperAnchorOutput:
    """
    On-demand load local faster-whisper-large-v3 on GPU, transcribe separated vocals with VAD,
    derive coarse line anchors + mismatch screening, and immediately release VRAM.
    """
    if not config.whisper_ready:
        raise RuntimeError(
            f"本地 Whisper 模型未就绪（检查 faster-whisper 安装与路径: {config.whisper_model_dir}）"
        )

    if cancel_check:
        cancel_check("whisper_anchoring")

    _ensure_cuda_dlls()
    _clear_cuda()

    from faster_whisper import WhisperModel  # lazy import

    whisper_lang = _resolve_whisper_language(language, prepared_lines)
    if progress_callback:
        progress_callback(
            "whisper_anchoring",
            56,
            f"正在加载本地 faster-whisper-large-v3（语种={whisper_lang or 'auto'}）...",
        )

    model: Any = None
    segments_out: List[WhisperSegment] = []
    detected_lang: Optional[str] = None
    peak_mb: Optional[float] = None

    audio_16k = _load_audio_16k_mono(vocals_wav, offset_sec=offset_sec)

    try:
        try:
            model = WhisperModel(
                str(config.whisper_model_dir),
                device="cuda",
                compute_type="int8_float16",
                local_files_only=True,
            )
        except Exception:
            model = WhisperModel(
                str(config.whisper_model_dir),
                device="cuda",
                compute_type="float16",
                local_files_only=True,
            )

        if cancel_check:
            cancel_check("whisper_anchoring")

        if progress_callback:
            progress_callback(
                "whisper_anchoring",
                59,
                "正在运行 Whisper VAD 粗转写以提取语音时间锚点...",
            )

        seg_iter, info = model.transcribe(
            audio_16k,
            language=whisper_lang,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            beam_size=3,
            condition_on_previous_text=False,
        )
        detected_lang = getattr(info, "language", None)
        effective_dur = max(1.0, duration_sec - offset_sec)

        for seg in seg_iter:
            if cancel_check:
                cancel_check("whisper_anchoring")
            txt = (seg.text or "").strip()
            if txt:
                segments_out.append(
                    WhisperSegment(
                        start=float(seg.start) + offset_sec,
                        end=float(seg.end) + offset_sec,
                        text=txt,
                    )
                )
            if progress_callback:
                ratio = min(1.0, max(0.0, float(seg.end) / effective_dur))
                prog = 59 + int(ratio * 13)  # 59 -> 72
                progress_callback(
                    "whisper_anchoring",
                    prog,
                    f"Whisper 粗锚点提取中（{float(seg.end) + offset_sec:.1f}s / {duration_sec:.1f}s）...",
                )
    finally:
        if model is not None:
            del model
        peak_mb = _clear_cuda()

    if cancel_check:
        cancel_check("whisper_anchoring")

    anchor_starts, anchor_ends, overlap_ratio, matched_lines, mismatch_reason = (
        _compute_overlap_and_anchors(
            prepared_lines,
            segments_out,
            duration_sec,
            offset_sec,
        )
    )

    return WhisperAnchorOutput(
        segments=segments_out,
        anchorStarts=anchor_starts,
        anchorEnds=anchor_ends,
        overlapRatio=overlap_ratio,
        matchedLineCount=matched_lines,
        mismatchReason=mismatch_reason,
        detectedLanguage=detected_lang,
        vramPeakMb=peak_mb,
    )

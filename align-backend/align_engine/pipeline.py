"""Standalone core audio alignment pipeline: FFmpeg -> audio-separator -> [Whisper/LRC Anchor] -> TIFA -> post-processing."""

from __future__ import annotations

import argparse
import gc
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import soundfile as sf
import textgrid

from .config import (
    ALIGN_STRATEGIES,
    INPUT_MODES,
    PRESET_MODELS,
    SUPPORTED_LANGUAGES,
    AlignConfig,
)
from .health import (
    HealthReport,
    LyricLine,
    PreparedLyricLine,
    PreprocessedInfo,
    evaluate_health_report,
    format_aligned_lrc,
    postprocess_lines,
    preprocess_lyrics,
)
from .whisper_anchor import run_whisper_anchoring

ProgressCallback = Callable[[str, int, str], None]

SILENCE_MARKS = {"", "SP", "AP", "sil", "<eps>", "pau"}
SKIPPED_STATE_RE = re.compile(r"skipped\s+state|skipping\s+state", re.IGNORECASE)
ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
NORM_CHAR_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\u3400-\u4dbf\uac00-\ud7afA-Za-z0-9]+")


class JobCancelledError(RuntimeError):
    """Raised when an alignment job is cancelled by the user."""


class CancellationToken:
    """Thread-safe cancellation flag + active subprocess handle for immediate termination."""

    def __init__(self) -> None:
        self.event = threading.Event()
        self._lock = threading.Lock()
        self._active_process: Optional[subprocess.Popen[str]] = None

    @property
    def is_cancelled(self) -> bool:
        return self.event.is_set()

    def check(self, stage: str = "") -> None:
        if self.event.is_set():
            msg = f"任务已在 {stage} 阶段取消" if stage else "任务已取消"
            raise JobCancelledError(msg)

    def register_process(self, proc: Optional[subprocess.Popen[str]]) -> None:
        with self._lock:
            self._active_process = proc
            if proc is not None and self.event.is_set():
                self._kill_proc_locked()

    def clear_process(self, proc: Optional[subprocess.Popen[str]] = None) -> None:
        with self._lock:
            if proc is None or self._active_process is proc:
                self._active_process = None

    def cancel(self) -> bool:
        already = self.event.is_set()
        self.event.set()
        with self._lock:
            self._kill_proc_locked()
        return not already

    def _kill_proc_locked(self) -> None:
        proc = self._active_process
        if proc is None:
            return
        try:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=1.5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=2.0)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def _run_cancellable_subprocess(
    cmd: List[str],
    cancel_token: Optional[CancellationToken],
    *,
    stage: str,
    env: Optional[Dict[str, str]] = None,
    cwd: Optional[str] = None,
) -> Tuple[int, str, str]:
    if cancel_token is not None:
        cancel_token.check(stage)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        cwd=cwd,
    )
    if cancel_token is not None:
        cancel_token.register_process(proc)
    try:
        stdout, stderr = proc.communicate()
    finally:
        if cancel_token is not None:
            cancel_token.clear_process(proc)

    if cancel_token is not None:
        cancel_token.check(stage)

    return proc.returncode, stdout or "", stderr or ""


# Valid 2-char Japanese kana digraphs supported by g2pflow's _KANA_TO_ROMAJI table
_JA_VALID_DIGRAPHS = frozenset({
    "きゃ", "きゅ", "きょ", "きぇ", "ぎゃ", "ぎゅ", "ぎょ", "ぎぇ",
    "しゃ", "しゅ", "しょ", "しぇ", "じゃ", "じゅ", "じょ", "じぇ",
    "ちゃ", "ちゅ", "ちょ", "ちぇ", "にゃ", "にゅ", "にょ", "にぇ",
    "ひゃ", "ひゅ", "ひょ", "ひぇ", "びゃ", "びゅ", "びょ", "びぇ",
    "ぴゃ", "ぴゅ", "ぴょ", "ぴぇ", "みゃ", "みゅ", "みょ", "みぇ",
    "りゃ", "りゅ", "りょ", "りぇ",
    "いぇ",
    "うぁ", "うぃ", "うぇ", "うぉ",
    "くぁ", "くぃ", "くぇ", "くぉ", "ぐぁ", "ぐぃ", "ぐぇ", "ぐぉ",
    "すぁ", "すぃ", "すぇ", "すぉ", "ずぁ", "ずぃ", "ずぇ", "ずぉ",
    "つぁ", "つぃ", "つぇ", "つぉ",
    "てぃ", "てゅ", "でぃ", "でゅ", "とぅ", "どぅ",
    "ふぁ", "ふぃ", "ふぇ", "ふぉ", "ぶぁ", "ぶぃ", "ぶぇ", "ぶぉ",
    "ぷぁ", "ぷぃ", "ぷぇ", "ぷぉ",
    "ぬぁ", "ぬぃ", "ぬぇ", "ぬぉ", "むぁ", "むぃ", "むぇ", "むぉ",
    "るぁ", "るぃ", "るぇ", "るぉ",
    "ゔぁ", "ゔぃ", "ゔぇ", "ゔぉ",
    "ぢゃ", "ぢゅ", "ぢぇ", "ぢょ", "づぁ", "づぉ",
})

_JA_SMALL_TO_FULL = str.maketrans({
    "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お",
    "ゃ": "や", "ゅ": "ゆ", "ょ": "よ", "ゎ": "わ",
    "ァ": "ア", "ィ": "イ", "ゥ": "ウ", "ェ": "エ", "ォ": "オ",
    "ャ": "ヤ", "ュ": "ユ", "ョ": "ヨ", "ヮ": "ワ",
    "ヵ": "カ", "ヶ": "ケ",
})


def _to_hira_char(ch: str) -> str:
    cp = ord(ch)
    if 0x30A1 <= cp < 0x30A1 + 0x5E:
        return chr(cp - 0x30A1 + 0x3041)
    return ch


def _sanitize_tifa_text(text: str, primary_lang: str) -> str:
    """
    Sanitize text strictly for TIFA G2P input (never alters displayed lyrics).
    In Japanese, expressive unpaired small kana (e.g. あぁ, ねぇ, はぁ, わぁ) are not
    in g2pflow's romaji dict and crash G2P; promote unpaired small kana to full-size
    while keeping valid digraphs (ふぁ, ティ, きゃ, ヴァ, ...) intact.
    """
    if primary_lang != "ja":
        return text
    out: List[str] = []
    for ch in text:
        if ord(ch) in _JA_SMALL_TO_FULL:
            prev_hira = _to_hira_char(out[-1]) if out else ""
            cur_hira = _to_hira_char(ch)
            if (prev_hira + cur_hira) in _JA_VALID_DIGRAPHS:
                out.append(ch)
            else:
                out.append(ch.translate(_JA_SMALL_TO_FULL))
        else:
            out.append(ch)
    return "".join(out)


def _norm_align_text(text: str) -> str:
    return "".join(NORM_CHAR_RE.findall(text)).translate(_JA_SMALL_TO_FULL).lower()


def _pick_dominant_cluster(chunk: List[Any], gap_thresh_sec: float = 4.5) -> List[Any]:
    """
    If a single line's tokens span a huge internal silence gap (>= 4.5s), one end was
    almost certainly grabbed onto a stray vocal tail across an instrumental interlude.
    Split at gaps >= gap_thresh_sec and keep the dominant cluster (most matched chars).
    """
    if len(chunk) <= 1:
        return chunk

    clusters: List[List[Any]] = [[chunk[0]]]
    for iv in chunk[1:]:
        if float(iv.minTime) - float(clusters[-1][-1].maxTime) >= gap_thresh_sec:
            clusters.append([iv])
        else:
            clusters[-1].append(iv)

    if len(clusters) == 1:
        return chunk

    def _cluster_score(cl: List[Any]) -> Tuple[int, float]:
        chars = sum(len(_norm_align_text(iv.mark)) for iv in cl)
        span = float(cl[-1].maxTime) - float(cl[0].minTime)
        return (chars, span)

    return max(clusters, key=_cluster_score)


def _map_words_to_lines(
    prepared_lines: List[PreparedLyricLine],
    words: List[Any],
    offset_sec: float,
) -> Tuple[List[Dict[str, Any]], int, int]:
    """
    Map TIFA TextGrid word intervals back to lyric lines by matching surface text
    character-by-character. Works identically for single-char CJK (zh/yue),
    multi-char MeCab words (ja), and space-delimited English words without drift.
    """
    norm_marks = [_norm_align_text(iv.mark) for iv in words]
    norm_lines = [_norm_align_text(pl.sungText) for pl in prepared_lines]

    total_expected_chars = sum(len(nl) for nl in norm_lines)
    total_aligned_chars = 0

    raw_lines: List[Dict[str, Any]] = []
    idx = 0
    n_words = len(words)
    last_end = offset_sec

    for pl, norm_line in zip(prepared_lines, norm_lines):
        chunk: List[Any] = []
        pos = 0
        line_len = len(norm_line)

        while idx < n_words and pos < line_len:
            m = norm_marks[idx]
            if not m:
                idx += 1
                continue
            found = norm_line.find(m, pos)
            if found != -1 and (found - pos) <= 8:
                chunk.append(words[idx])
                total_aligned_chars += len(m)
                pos = found + len(m)
                idx += 1
            else:
                break

        if chunk:
            chunk = _pick_dominant_cluster(chunk)
            b = float(chunk[0].minTime) + offset_sec
            e = float(chunk[-1].maxTime) + offset_sec
            # Guard against any single token absorbing a long instrumental interlude (>= 5.0s):
            # whichever side of the stretched token holds more characters is where the line is sung.
            if len(chunk) >= 2:
                tok_durs = [float(iv.maxTime) - float(iv.minTime) for iv in chunk]
                max_k = max(range(len(chunk)), key=lambda i: tok_durs[i])
                if tok_durs[max_k] >= 5.0:
                    chars_before = sum(len(_norm_align_text(iv.mark)) for iv in chunk[:max_k])
                    chars_mid = len(_norm_align_text(chunk[max_k].mark))
                    chars_after = sum(len(_norm_align_text(iv.mark)) for iv in chunk[max_k + 1 :])
                    if chars_after > chars_before:
                        est_prefix = min(3.5, max(0.4, (chars_before + chars_mid) * 0.32))
                        b = max(b, float(chunk[max_k].maxTime) + offset_sec - est_prefix)
                    elif chars_before > chars_after:
                        est_suffix = min(3.5, max(0.5, (chars_after + chars_mid) * 0.35))
                        e = min(e, float(chunk[max_k].minTime) + offset_sec + est_suffix)
            last_tok_b = float(chunk[-1].minTime) + offset_sec
            last_tok_e = float(chunk[-1].maxTime) + offset_sec
            last_end = max(last_end, e)
        else:
            b = last_end
            e = last_end + 0.2
            last_tok_b = b
            last_tok_e = e
            last_end = e

        raw_lines.append(
            {
                "text": pl.displayText,
                "sungText": pl.sungText,
                "beginSec": b,
                "endSec": e,
                "lastTokenBeginSec": last_tok_b,
                "lastTokenEndSec": last_tok_e,
            }
        )

    char_deficit = max(0, total_expected_chars - total_aligned_chars)
    return raw_lines, char_deficit, total_expected_chars


@dataclass
class AnchorWindow:
    line_start: int  # inclusive
    line_end: int  # exclusive
    win_start_sec: float
    win_end_sec: float
    anchor_starts: List[float]
    anchor_ends: List[float]


def _interpolate_anchors(
    anchor_starts: List[Optional[float]],
    anchor_ends: List[Optional[float]],
    duration_sec: float,
    offset_sec: float,
) -> Tuple[List[float], List[float]]:
    """Fill missing anchors smoothly by linear interpolation and enforce monotonicity."""
    n = len(anchor_starts)
    known = [(i, float(t)) for i, t in enumerate(anchor_starts) if t is not None]
    if not known:
        step = max(0.5, (duration_sec - offset_sec) / max(1, n))
        starts = [min(duration_sec - 0.2, offset_sec + i * step) for i in range(n)]
        ends = [min(duration_sec, s + min(4.0, step)) for s in starts]
        return starts, ends

    starts_out: List[float] = [0.0] * n
    # Fill before first known
    first_i, first_t = known[0]
    for i in range(first_i):
        starts_out[i] = max(offset_sec, first_t - (first_i - i) * 3.0)
    # Fill known and gaps between known
    for k in range(len(known)):
        cur_i, cur_t = known[k]
        starts_out[cur_i] = max(offset_sec, min(duration_sec - 0.1, cur_t))
        if k + 1 < len(known):
            nxt_i, nxt_t = known[k + 1]
            span = nxt_i - cur_i
            if span > 1:
                for step_idx in range(1, span):
                    frac = step_idx / span
                    starts_out[cur_i + step_idx] = starts_out[cur_i] + frac * max(0.2, nxt_t - cur_t)
    # Fill after last known
    last_i, last_t = known[-1]
    for i in range(last_i + 1, n):
        starts_out[i] = min(duration_sec - 0.2, last_t + (i - last_i) * 3.0)

    # Enforce monotonic non-decreasing starts
    for i in range(1, n):
        if starts_out[i] < starts_out[i - 1]:
            starts_out[i] = starts_out[i - 1]

    ends_out: List[float] = [0.0] * n
    for i in range(n):
        ae = anchor_ends[i]
        if ae is not None and ae > starts_out[i] + 0.1:
            e = min(duration_sec, float(ae))
        elif i + 1 < n:
            e = min(duration_sec, max(starts_out[i] + 0.5, min(starts_out[i + 1], starts_out[i] + 8.0)))
        else:
            e = min(duration_sec, starts_out[i] + 6.0)
        ends_out[i] = e

    return starts_out, ends_out


def _build_anchor_windows(
    prepared_lines: List[PreparedLyricLine],
    anchor_starts_raw: List[Optional[float]],
    anchor_ends_raw: List[Optional[float]],
    duration_sec: float,
    offset_sec: float,
    *,
    pad_sec: float = 3.0,
    gap_split_sec: float = 6.0,
    max_window_sec: float = 65.0,
    max_window_lines: int = 24,
) -> List[AnchorWindow]:
    """Group consecutive lines into time-contiguous segments with ±pad_sec buffers (clamped at tight boundaries)."""
    n = len(prepared_lines)
    if n == 0:
        return []

    starts, ends = _interpolate_anchors(anchor_starts_raw, anchor_ends_raw, duration_sec, offset_sec)

    groups: List[Tuple[int, int]] = []
    g_start = 0
    for i in range(1, n):
        gap = starts[i] - ends[i - 1]
        span = ends[i] - starts[g_start]
        line_cnt = i - g_start
        if gap >= gap_split_sec or span >= max_window_sec or line_cnt >= max_window_lines:
            groups.append((g_start, i))
            g_start = i
    groups.append((g_start, n))

    windows: List[AnchorWindow] = []
    for g_idx, (s_idx, e_idx) in enumerate(groups):
        seg_start = starts[s_idx]
        seg_end = max(ends[e_idx - 1], starts[e_idx - 1] + 1.5)

        # Full ±pad_sec around intros/interludes; clamp gently when split mid-verse so
        # adjacent windows don't steal each other's singing, and keep post-interlude
        # windows clear of the previous line's sustained vocal tail.
        left_pad = pad_sec
        if g_idx > 0:
            prev_end = max(ends[s_idx - 1], starts[s_idx - 1] + 0.5)
            inter_gap = seg_start - prev_end
            if inter_gap < pad_sec * 2:
                left_pad = max(0.4, min(pad_sec, inter_gap * 0.5 + 0.4))
            else:
                left_pad = min(pad_sec, max(1.0, inter_gap - 2.0))

        right_pad = pad_sec
        if g_idx + 1 < len(groups):
            next_start = starts[groups[g_idx + 1][0]]
            inter_gap = next_start - seg_end
            if inter_gap < pad_sec * 2:
                right_pad = max(0.4, min(pad_sec, inter_gap * 0.5 + 0.4))

        win_start = max(offset_sec, seg_start - left_pad)
        win_end = min(duration_sec, seg_end + right_pad)
        if win_end < win_start + 1.5:
            win_end = min(duration_sec, win_start + 2.0)
        windows.append(
            AnchorWindow(
                line_start=s_idx,
                line_end=e_idx,
                win_start_sec=win_start,
                win_end_sec=win_end,
                anchor_starts=starts[s_idx:e_idx],
                anchor_ends=ends[s_idx:e_idx],
            )
        )
    return windows


LRC_TRUSTED_GUARD_SEC = 2.0


def _clean_lrc_anchors(
    raw_anchors: List[Optional[float]],
    duration_sec: float,
    offset_sec: float,
) -> Tuple[List[Optional[float]], List[bool]]:
    """
    Separate trustworthy LRC timestamps from broken/squeezed/colliding ones.
    Returns (cleaned_anchors, is_trusted_flags) where untrusted lines are set to None
    so downstream windowing re-aligns them freely instead of slicing bad audio windows.
    """
    n = len(raw_anchors)
    cleaned: List[Optional[float]] = [None] * n
    trusted: List[bool] = [False] * n

    # Pass 1: Basic bounds & monotonicity / reversal check
    # Preserves healthy prefix + user-edited nails while clearing stale/colliding subsequent lines.
    last_good_t: Optional[float] = None
    for i, raw_t in enumerate(raw_anchors):
        if raw_t is None or raw_t < 0.0 or raw_t >= duration_sec - 0.05:
            continue
        if raw_t < offset_sec - 0.25:
            continue
        # Zero-second pile-up (multiple lines at 00:00.00 or non-first line at 0s)
        if raw_t <= 0.05 and (i > 0 or (i + 1 < n and raw_anchors[i + 1] is not None and raw_anchors[i + 1] <= 0.05)):
            continue
        if last_good_t is not None and raw_t <= last_good_t + 0.05:
            # Time reversal or exact collision with earlier trusted line -> stale/bad anchor
            continue
        # Guard against a single wild forward outlier (e.g. one line jumped way ahead of 2+ monotonic successors)
        if last_good_t is not None and i + 2 < n:
            succ = [
                t
                for t in raw_anchors[i + 1 : min(n, i + 5)]
                if t is not None and last_good_t + 0.2 < t < raw_t - 0.5
            ]
            if len(succ) >= 2 and all(succ[k] < succ[k + 1] for k in range(len(succ) - 1)):
                continue

        cleaned[i] = float(raw_t)
        trusted[i] = True
        last_good_t = float(raw_t)

    # Pass 2: Detect squeezed/teleport runs (<= 0.45s gap) without blaming a healthy preceding nail
    prev_raw_t: Optional[float] = None
    last_trusted_t: Optional[float] = None
    for i in range(n):
        t = cleaned[i]
        if t is None:
            continue
        # If this line is squeezed right after the raw predecessor OR last trusted anchor -> untrusted
        if prev_raw_t is not None and (t - prev_raw_t) <= 0.45:
            cleaned[i] = None
            trusted[i] = False
            prev_raw_t = t
            continue
        if last_trusted_t is not None and (t - last_trusted_t) <= 0.45:
            cleaned[i] = None
            trusted[i] = False
            prev_raw_t = t
            continue

        # Check if this line starts a collapsed tail after a huge jump (>= 20s)
        # (e.g. TIFA stalled across an interlude and crammed the rest of the song near the end).
        if last_trusted_t is not None and (t - last_trusted_t) >= 20.0 and i + 2 < n:
            tail_times = [cleaned[k] for k in range(i, n) if cleaned[k] is not None]
            if len(tail_times) >= 3:
                squeezed_in_tail = sum(
                    1
                    for k in range(len(tail_times) - 1)
                    if (tail_times[k + 1] - tail_times[k]) <= 0.45
                )
                tail_span = tail_times[-1] - tail_times[0]
                avg_line_sec = tail_span / max(1, len(tail_times) - 1)
                if squeezed_in_tail >= 2 or avg_line_sec < 2.2:
                    for k in range(i, n):
                        cleaned[k] = None
                        trusted[k] = False
                    break

        prev_raw_t = t
        last_trusted_t = t

    return cleaned, trusted


def _build_lrc_repair_windows(
    prepared_lines: List[PreparedLyricLine],
    cleaned_anchors: List[Optional[float]],
    trusted_flags: List[bool],
    duration_sec: float,
    offset_sec: float,
) -> List[AnchorWindow]:
    """
    Build windows tailored for LRC refinement & progressive repair:
    - Trusted-only runs: tight local windows (<= 8 lines / 32s, ±1.2s) for gentle micro-refinement.
    - Untrusted (bad-anchor) runs: anchored on the immediately preceding trusted line (as a vocal nail)
      and stretched all the way to the next trusted anchor (or song end if no next trusted anchor).
    """
    n = len(prepared_lines)
    if n == 0:
        return []

    if all(trusted_flags):
        return _build_anchor_windows(
            prepared_lines,
            cleaned_anchors,
            [None] * n,
            duration_sec,
            offset_sec,
            pad_sec=1.2,
            gap_split_sec=5.0,
            max_window_sec=32.0,
            max_window_lines=8,
        )

    # Identify maximal untrusted spans [u_start, u_end)
    untrusted_spans: List[Tuple[int, int]] = []
    i = 0
    while i < n:
        if not trusted_flags[i]:
            s = i
            while i < n and not trusted_flags[i]:
                i += 1
            untrusted_spans.append((s, i))
        else:
            i += 1

    # Mark which line index starts each repair window (pulling in 1 preceding trusted nail if available)
    segments: List[Tuple[str, int, int]] = []  # ("trusted" | "repair", start_idx, end_idx)
    cursor = 0
    for u_start, u_end in untrusted_spans:
        nail_start = u_start - 1 if (u_start > cursor and trusted_flags[u_start - 1]) else u_start
        if nail_start > cursor:
            segments.append(("trusted", cursor, nail_start))
        segments.append(("repair", nail_start, u_end))
        cursor = u_end
    if cursor < n:
        segments.append(("trusted", cursor, n))

    windows: List[AnchorWindow] = []
    for kind, s_idx, e_idx in segments:
        if kind == "trusted":
            sub_prepared = prepared_lines[s_idx:e_idx]
            sub_anchors = cleaned_anchors[s_idx:e_idx]
            # Bound the last trusted line's end by the next segment's first trusted anchor if known
            next_bound = duration_sec
            if e_idx < n and cleaned_anchors[e_idx] is not None:
                next_bound = min(duration_sec, float(cleaned_anchors[e_idx]) + 0.5)
            sub_wins = _build_anchor_windows(
                sub_prepared,
                sub_anchors,
                [None] * len(sub_prepared),
                next_bound,
                offset_sec,
                pad_sec=1.2,
                gap_split_sec=5.0,
                max_window_sec=32.0,
                max_window_lines=8,
            )
            for w in sub_wins:
                windows.append(
                    AnchorWindow(
                        line_start=s_idx + w.line_start,
                        line_end=s_idx + w.line_end,
                        win_start_sec=w.win_start_sec,
                        win_end_sec=w.win_end_sec,
                        anchor_starts=w.anchor_starts,
                        anchor_ends=w.anchor_ends,
                    )
                )
        else:
            # Repair span: start right at the nail (or previous trusted line / offset_sec),
            # extend all the way to the NEXT trusted anchor (or duration_sec if none).
            if cleaned_anchors[s_idx] is not None:
                win_start = max(offset_sec, float(cleaned_anchors[s_idx]) - 0.5)
            elif s_idx > 0 and cleaned_anchors[s_idx - 1] is not None:
                win_start = max(offset_sec, float(cleaned_anchors[s_idx - 1]) + 0.5)
            else:
                win_start = offset_sec

            next_trusted_t: Optional[float] = None
            for k in range(e_idx, n):
                if trusted_flags[k] and cleaned_anchors[k] is not None:
                    next_trusted_t = float(cleaned_anchors[k])
                    break

            if next_trusted_t is not None:
                win_end = min(duration_sec, max(win_start + 2.0, next_trusted_t + 0.5))
            else:
                win_end = duration_sec

            span_len = max(1, e_idx - s_idx)
            step = max(0.5, (win_end - win_start) / span_len)
            fallback_starts = [
                float(cleaned_anchors[idx]) if cleaned_anchors[idx] is not None else min(win_end - 0.2, win_start + (idx - s_idx) * step)
                for idx in range(s_idx, e_idx)
            ]
            fallback_ends = [min(win_end, st + min(4.0, step)) for st in fallback_starts]
            windows.append(
                AnchorWindow(
                    line_start=s_idx,
                    line_end=e_idx,
                    win_start_sec=win_start,
                    win_end_sec=win_end,
                    anchor_starts=fallback_starts,
                    anchor_ends=fallback_ends,
                )
            )

    return windows


def _apply_trusted_anchor_guard(
    raw_lines: List[Dict[str, Any]],
    cleaned_anchors: List[Optional[float]],
    trusted_flags: List[bool],
    duration_sec: float,
    *,
    max_shift_sec: float = LRC_TRUSTED_GUARD_SEC,
) -> int:
    """
    Enforce a strict ±max_shift_sec guardrail on trusted LRC anchors.
    If TIFA shifts a trusted line beyond max_shift_sec or produces a degraded duration
    (<= 0.45s or >= 20.0s), revert that line's beginSec to the original trusted anchor.
    Untrusted lines are left untouched so TIFA can freely repair them.
    """
    n = len(raw_lines)
    reverted = 0
    for i in range(n):
        if not trusted_flags[i] or cleaned_anchors[i] is None:
            continue
        orig_t = float(cleaned_anchors[i])
        cur_b = float(raw_lines[i]["beginSec"])
        cur_e = float(raw_lines[i]["endSec"])
        cur_dur = cur_e - cur_b
        degraded = cur_dur <= 0.45 or cur_dur >= 20.0
        if abs(cur_b - orig_t) > max_shift_sec or degraded:
            next_bound = duration_sec
            if i + 1 < n:
                nxt_t = float(cleaned_anchors[i + 1]) if (trusted_flags[i + 1] and cleaned_anchors[i + 1] is not None) else float(raw_lines[i + 1]["beginSec"])
                if nxt_t > orig_t + 0.3:
                    next_bound = min(duration_sec, nxt_t)
            safe_end = min(next_bound, max(orig_t + 0.6, min(cur_e, orig_t + 8.0) if cur_e > orig_t + 0.45 else orig_t + 4.0))
            raw_lines[i] = dict(raw_lines[i])
            raw_lines[i]["beginSec"] = orig_t
            raw_lines[i]["endSec"] = max(orig_t + 0.3, safe_end)
            raw_lines[i]["lastTokenBeginSec"] = orig_t
            raw_lines[i]["lastTokenEndSec"] = raw_lines[i]["endSec"]
            reverted += 1
    return reverted


def _slice_wav_mono(src_wav: Path, dst_wav: Path, start_sec: float, end_sec: float) -> None:
    """Fast PCM WAV slicing via soundfile (no subprocess overhead)."""
    with sf.SoundFile(str(src_wav)) as f_in:
        sr = f_in.samplerate
        total_frames = len(f_in)
        s_frame = max(0, min(total_frames - 1, int(round(start_sec * sr))))
        e_frame = max(s_frame + 1, min(total_frames, int(round(end_sec * sr))))
        f_in.seek(s_frame)
        data = f_in.read(frames=e_frame - s_frame, dtype="float32")
    if data.ndim == 2:
        data = data.mean(axis=1)
    sf.write(str(dst_wav), data, sr, subtype="PCM_16")


@dataclass
class StageTiming:
    transcodeSec: float = 0.0
    separateSec: float = 0.0
    whisperSec: float = 0.0
    alignSec: float = 0.0
    postprocessSec: float = 0.0
    totalSec: float = 0.0


@dataclass
class AlignResult:
    alignedLrcRaw: str
    lines: List[LyricLine]
    healthReport: HealthReport
    cacheKey: str
    vocalsPath: str
    durationSec: float
    cacheHit: bool
    separateVocals: bool
    preset: str
    language: str
    offsetSec: float
    inputMode: str = "txt"
    alignStrategy: str = "tifa_global"
    strategyUsed: str = "tifa_global"
    strategyNote: Optional[str] = None
    whisperInfo: Optional[Dict[str, Any]] = None
    timing: StageTiming = field(default_factory=StageTiming)
    vramPeakMb: Optional[float] = None
    preprocessedInfo: Optional[PreprocessedInfo] = None

    def to_api_dict(self, vocals_url_prefix: str = "/api/align/vocals") -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "alignedLrcRaw": self.alignedLrcRaw,
            "lines": [ln.to_dict() for ln in self.lines],
            "healthReport": self.healthReport.to_dict(),
            "vocalsAudioUrl": f"{vocals_url_prefix}/{self.cacheKey}.wav",
            "cacheKey": self.cacheKey,
            "durationSec": round(self.durationSec, 3),
            "cacheHit": self.cacheHit,
            "separateVocals": self.separateVocals,
            "preset": self.preset,
            "language": self.language,
            "offsetSec": round(self.offsetSec, 3),
            "inputMode": self.inputMode,
            "alignStrategy": self.alignStrategy,
            "strategyUsed": self.strategyUsed,
            "strategyNote": self.strategyNote,
            "timing": {k: round(v, 3) for k, v in asdict(self.timing).items()},
            "vramPeakMb": round(self.vramPeakMb, 1) if self.vramPeakMb is not None else None,
        }
        if self.preprocessedInfo is not None:
            payload["preprocessedInfo"] = self.preprocessedInfo.to_dict()
        if self.whisperInfo is not None:
            payload["whisperInfo"] = self.whisperInfo
        return payload


def _emit(cb: Optional[ProgressCallback], stage: str, progress: int, message: str) -> None:
    if cb is not None:
        cb(stage, max(0, min(100, int(progress))), message)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _clear_cuda_cache() -> Optional[float]:
    """Force garbage collection and release PyTorch CUDA cached memory; returns peak MB if available."""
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


def _probe_nvidia_smi_used_mb() -> Optional[float]:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        ).strip()
        first = out.splitlines()[0].strip()
        return float(first)
    except Exception:
        return None


def transcode_to_clean_wav(
    input_path: Path,
    output_wav: Path,
    ffmpeg_bin: str,
    *,
    channels: int = 2,
    sample_rate: int = 44100,
    offset_sec: float = 0.0,
    cancel_token: Optional[CancellationToken] = None,
) -> float:
    """Transcode any audio file to clean PCM WAV with metadata/video stripped."""
    cmd = [ffmpeg_bin, "-y", "-v", "error"]
    if offset_sec > 0.0:
        cmd.extend(["-ss", f"{offset_sec:.3f}"])
    cmd.extend(
        [
            "-i",
            str(input_path),
            "-vn",
            "-map_metadata",
            "-1",
            "-ac",
            str(channels),
            "-ar",
            str(sample_rate),
            "-c:a",
            "pcm_s16le",
            str(output_wav),
        ]
    )
    returncode, stdout, stderr = _run_cancellable_subprocess(
        cmd,
        cancel_token,
        stage="transcoding",
    )
    if returncode != 0 or not output_wav.is_file():
        raise RuntimeError(f"FFmpeg 转码失败: {stderr.strip() or stdout.strip()}")
    info = sf.info(str(output_wav))
    return float(info.duration)


def _ensure_cuda_dlls_visible() -> None:
    """Expose PyTorch's bundled CUDA 12 & cuDNN 9 DLLs to ONNX Runtime on Windows."""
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


def separate_vocals_cached(
    clean_wav: Path,
    target_vocals_wav: Path,
    preset: str,
    config: AlignConfig,
    *,
    cancel_token: Optional[CancellationToken] = None,
) -> Optional[float]:
    """Run audio-separator to extract vocals stem and save atomically to cache."""
    if preset not in PRESET_MODELS:
        raise ValueError(f"不支持的分离预设: {preset}，可选: {list(PRESET_MODELS.keys())}")

    if cancel_token is not None:
        cancel_token.check("separating")

    model_filename = PRESET_MODELS[preset]["model_filename"]
    config.ensure_dirs()
    config.ensure_ffmpeg_on_path()
    _ensure_cuda_dlls_visible()

    _clear_cuda_cache()

    from audio_separator.separator import Separator  # lazy import to keep startup fast

    peak_mb: Optional[float] = None
    with tempfile.TemporaryDirectory(prefix="sep_") as tmp_dir:
        tmp_out = Path(tmp_dir)
        separator = Separator(
            model_file_dir=str(config.separator_model_dir),
            output_dir=str(tmp_out),
            output_format="WAV",
            output_single_stem="Vocals",
        )
        try:
            if cancel_token is not None:
                cancel_token.check("separating")
            separator.load_model(model_filename=model_filename)
            if cancel_token is not None:
                cancel_token.check("separating")
            output_files = separator.separate(str(clean_wav))
        finally:
            del separator
            peak_mb = _clear_cuda_cache()

        if cancel_token is not None:
            cancel_token.check("separating")

        if not output_files:
            raise RuntimeError("audio-separator 未生成输出文件")

        resolved: List[Path] = []
        for f in output_files:
            p = Path(f)
            if not p.is_absolute():
                p = tmp_out / p
            if p.is_file():
                resolved.append(p)

        vocals_src: Optional[Path] = None
        for p in resolved:
            if "vocal" in p.name.lower():
                vocals_src = p
                break
        if vocals_src is None and resolved:
            vocals_src = resolved[0]
        if vocals_src is None:
            raise RuntimeError(f"未找到分离后的人声 WAV，输出列表: {output_files}")

        tmp_target = target_vocals_wav.with_suffix(".wav.tmp")
        shutil.copy2(vocals_src, tmp_target)
        os.replace(tmp_target, target_vocals_wav)

    return peak_mb


def _resolve_tifa_langs(language: str, prepared_lines: List[PreparedLyricLine]) -> Tuple[str, str]:
    primary_lang, extended_lang = SUPPORTED_LANGUAGES[language]
    sung_joined = " ".join(pl.sungText for pl in prepared_lines)
    if primary_lang == "zh":
        if re.search(r"[\u3040-\u30ff]", sung_joined):
            primary_lang, extended_lang = "ja", "en"
        elif not re.search(r"[\u4e00-\u9fff]", sung_joined) and len(re.findall(r"[A-Za-z]", sung_joined)) >= 10:
            primary_lang, extended_lang = "en", "zh"
    return primary_lang, extended_lang


def _invoke_tifa_dir(
    in_dir: Path,
    out_dir: Path,
    primary_lang: str,
    extended_lang: str,
    config: AlignConfig,
    cancel_token: Optional[CancellationToken],
) -> Tuple[int, str]:
    tifa_py = config.tifa_python or sys.executable
    cmd = [
        tifa_py,
        str(config.tifa_infer_script),
        "-m",
        str(config.tifa_model_path),
        "-l",
        primary_lang,
        "-L",
        extended_lang,
        "--oov-handling",
        "force",
        "--skip-handling",
        "omit",
        "--num-workers",
        "0",
        "--batch-size",
        "1",
        str(in_dir),
        "-o",
        str(out_dir),
    ]

    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"

    returncode, stdout, stderr = _run_cancellable_subprocess(
        cmd,
        cancel_token,
        stage="aligning",
        env=env,
        cwd=str(config.tifa_infer_script.parent),
    )
    combined_log = ANSI_ESCAPE_RE.sub("", stdout + "\n" + stderr)
    return returncode, combined_log


def run_tifa_alignment(
    vocals_wav: Path,
    prepared_lines: List[PreparedLyricLine],
    language: str,
    offset_sec: float,
    config: AlignConfig,
    *,
    cancel_token: Optional[CancellationToken] = None,
) -> Tuple[List[Dict[str, Any]], int, int]:
    """
    Invoke TIFA forced alignment in an isolated subprocess (guarantees full VRAM release).
    Only feeds `sungText` to TIFA, then maps timestamps back with full `displayText`.
    Returns: (raw_aligned_lines, skipped_tokens_count, total_expected_chars)
    """
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"不支持的语种: {language}，可选: {list(SUPPORTED_LANGUAGES.keys())}")
    if not config.tifa_infer_script.is_file():
        raise FileNotFoundError(f"未找到 TIFA 推理脚本: {config.tifa_infer_script}")
    if not config.tifa_model_path.is_file():
        raise FileNotFoundError(f"未找到 TIFA 模型权重: {config.tifa_model_path}")

    primary_lang, extended_lang = _resolve_tifa_langs(language, prepared_lines)

    with tempfile.TemporaryDirectory(prefix="tifa_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_dir = tmp_path / "in"
        out_dir = tmp_path / "out"
        in_dir.mkdir(parents=True, exist_ok=True)
        out_dir.mkdir(parents=True, exist_ok=True)

        song_wav = in_dir / "song.wav"
        if offset_sec > 0.0:
            transcode_to_clean_wav(
                vocals_wav,
                song_wav,
                config.ffmpeg_bin,
                channels=1,
                sample_rate=44100,
                offset_sec=offset_sec,
                cancel_token=cancel_token,
            )
        else:
            shutil.copy2(vocals_wav, song_wav)

        (in_dir / "song.txt").write_text(
            " ".join(_sanitize_tifa_text(pl.sungText, primary_lang) for pl in prepared_lines) + "\n",
            encoding="utf-8",
        )

        returncode, combined_log = _invoke_tifa_dir(
            in_dir,
            out_dir,
            primary_lang,
            extended_lang,
            config,
            cancel_token,
        )

        tg_path = out_dir / "song.TextGrid"
        if returncode != 0 or not tg_path.is_file():
            key_lines = [
                line.strip()
                for line in combined_log.splitlines()
                if any(k in line for k in ("G2P failed", "ERROR", "Error", "Exception", "Skipping"))
            ]
            tail = "\n".join(key_lines[-8:] if key_lines else combined_log.strip().splitlines()[-15:])
            raise RuntimeError(f"TIFA 对齐推理失败 (code={returncode}): {tail}")

        tg = textgrid.TextGrid.fromFile(str(tg_path))
        words = [
            iv
            for iv in tg.tiers[0]
            if iv.mark.strip() and iv.mark.strip() not in SILENCE_MARKS
        ]

        if not words:
            raise RuntimeError("TIFA 对齐完成但未输出任何有效词级时间戳，请检查人声与歌词是否匹配。")

        log_skipped = len(SKIPPED_STATE_RE.findall(combined_log))
        raw_lines, char_deficit, total_expected_chars = _map_words_to_lines(
            prepared_lines,
            words,
            offset_sec,
        )
        skipped_tokens_count = max(log_skipped, char_deficit)

        return raw_lines, skipped_tokens_count, total_expected_chars


def run_windowed_tifa_alignment(
    vocals_wav: Path,
    prepared_lines: List[PreparedLyricLine],
    windows: List[AnchorWindow],
    language: str,
    config: AlignConfig,
    *,
    cancel_token: Optional[CancellationToken] = None,
) -> Tuple[List[Dict[str, Any]], int, int]:
    """
    Slice audio into anchored windows and align ALL windows in a single batched TIFA subprocess.
    Loads TIFA model.pt once on GPU, runs every window independently to prevent cross-section drift.
    """
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"不支持的语种: {language}，可选: {list(SUPPORTED_LANGUAGES.keys())}")
    if not config.tifa_infer_script.is_file():
        raise FileNotFoundError(f"未找到 TIFA 推理脚本: {config.tifa_infer_script}")
    if not config.tifa_model_path.is_file():
        raise FileNotFoundError(f"未找到 TIFA 模型权重: {config.tifa_model_path}")

    primary_lang, extended_lang = _resolve_tifa_langs(language, prepared_lines)

    with tempfile.TemporaryDirectory(prefix="tifa_win_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_dir = tmp_path / "in"
        out_dir = tmp_path / "out"
        in_dir.mkdir(parents=True, exist_ok=True)
        out_dir.mkdir(parents=True, exist_ok=True)

        for w_idx, win in enumerate(windows):
            if cancel_token is not None:
                cancel_token.check("aligning")
            stem = f"win_{w_idx:03d}"
            win_lines = prepared_lines[win.line_start : win.line_end]
            _slice_wav_mono(vocals_wav, in_dir / f"{stem}.wav", win.win_start_sec, win.win_end_sec)
            (in_dir / f"{stem}.txt").write_text(
                " ".join(_sanitize_tifa_text(pl.sungText, primary_lang) for pl in win_lines) + "\n",
                encoding="utf-8",
            )

        returncode, combined_log = _invoke_tifa_dir(
            in_dir,
            out_dir,
            primary_lang,
            extended_lang,
            config,
            cancel_token,
        )

        if returncode != 0:
            key_lines = [
                line.strip()
                for line in combined_log.splitlines()
                if any(k in line for k in ("G2P failed", "ERROR", "Error", "Exception", "Skipping"))
            ]
            tail = "\n".join(key_lines[-8:] if key_lines else combined_log.strip().splitlines()[-15:])
            raise RuntimeError(f"TIFA 分窗对齐推理失败 (code={returncode}): {tail}")

        all_raw_lines: List[Dict[str, Any]] = []
        total_char_deficit = 0
        total_expected_chars = 0
        succeeded_windows = 0

        for w_idx, win in enumerate(windows):
            stem = f"win_{w_idx:03d}"
            win_lines = prepared_lines[win.line_start : win.line_end]
            tg_path = out_dir / f"{stem}.TextGrid"
            words: List[Any] = []
            if tg_path.is_file():
                try:
                    tg = textgrid.TextGrid.fromFile(str(tg_path))
                    words = [
                        iv
                        for iv in tg.tiers[0]
                        if iv.mark.strip() and iv.mark.strip() not in SILENCE_MARKS
                    ]
                except Exception:
                    words = []

            if words:
                succeeded_windows += 1
                win_raw, deficit, exp_chars = _map_words_to_lines(
                    win_lines,
                    words,
                    win.win_start_sec,
                )
                all_raw_lines.extend(win_raw)
                total_char_deficit += deficit
                total_expected_chars += exp_chars
            else:
                # Graceful fallback to coarse anchors for this window
                for pl, a_start, a_end in zip(win_lines, win.anchor_starts, win.anchor_ends):
                    exp_c = len(_norm_align_text(pl.sungText))
                    total_expected_chars += exp_c
                    total_char_deficit += exp_c
                    all_raw_lines.append(
                        {
                            "text": pl.displayText,
                            "sungText": pl.sungText,
                            "beginSec": a_start,
                            "endSec": max(a_start + 0.3, a_end),
                            "lastTokenBeginSec": a_start,
                            "lastTokenEndSec": max(a_start + 0.3, a_end),
                        }
                    )

        if succeeded_windows == 0:
            raise RuntimeError("TIFA 分窗对齐未生成任何有效 TextGrid，请检查音频与歌词内容。")

        log_skipped = len(SKIPPED_STATE_RE.findall(combined_log))
        skipped_tokens_count = max(log_skipped, total_char_deficit)
        return all_raw_lines, skipped_tokens_count, total_expected_chars


def run_alignment_pipeline(
    audio_path: Path | str,
    lyrics_text: str,
    *,
    separate_vocals: bool = True,
    preset: str = "fast",
    language: str = "zh",
    offset_sec: float = 0.0,
    strip_bilingual: bool = True,
    strip_credits: bool = True,
    input_mode: str = "txt",
    align_strategy: str = "tifa_global",
    refine_from_line: Optional[int] = None,
    config: Optional[AlignConfig] = None,
    progress_callback: Optional[ProgressCallback] = None,
    cancel_token: Optional[CancellationToken] = None,
) -> AlignResult:
    """
    Execute the complete decoupled alignment pipeline:
    1. Transcoding & SHA-256 cache lookup
    2. Vocal separation (with SHA-256 cache & explicit CUDA cleanup)
    3. Anchoring & TIFA forced alignment:
       - tifa_global: full-track TIFA + automatic interlude self-healing
       - lrc_anchor:  preserve LRC timestamps -> ±3.0s windowed TIFA (auto-fallback if sparse)
       - whisper_tifa: local faster-whisper-large-v3 VAD -> mismatch screen -> windowed TIFA
    4. Post-processing & 5-item health diagnostics
    """
    t_total_start = time.perf_counter()
    cfg = config or AlignConfig()
    cfg.ensure_dirs()

    audio_p = Path(audio_path)
    if not audio_p.is_file():
        raise FileNotFoundError(f"音频文件不存在: {audio_p}")

    if preset not in PRESET_MODELS:
        raise ValueError(f"不支持的预设 '{preset}'，可选: {list(PRESET_MODELS.keys())}")
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"不支持的语种 '{language}'，可选: {list(SUPPORTED_LANGUAGES.keys())}")
    if input_mode not in INPUT_MODES:
        raise ValueError(f"不支持的输入模式 '{input_mode}'，可选: {list(INPUT_MODES)}")
    if align_strategy not in ALIGN_STRATEGIES:
        raise ValueError(f"不支持的对齐策略 '{align_strategy}'，可选: {list(ALIGN_STRATEGIES)}")
    if offset_sec < 0.0:
        raise ValueError("offset_sec 不能为负数")
    if refine_from_line is not None and refine_from_line < 1:
        raise ValueError("refine_from_line 必须为 >= 1 的行号（1-based）")

    def _check_cancel(stage: str) -> None:
        if cancel_token is not None:
            cancel_token.check(stage)

    try:
        _check_cancel("transcoding")

        prepared_lines, preprocessed_info = preprocess_lyrics(
            lyrics_text,
            strip_credits=strip_credits,
            strip_bilingual=strip_bilingual,
        )
        if not prepared_lines:
            raise ValueError("歌词内容为空，请提供纯文本或 LRC 歌词")
        if refine_from_line is not None and refine_from_line > len(prepared_lines):
            raise ValueError(
                f"refineFromLine ({refine_from_line}) 超出有效歌词行数 ({len(prepared_lines)})"
            )

        timing = StageTiming()
        vram_peaks: List[float] = []

        # Step 1: Hash & cache lookup
        _emit(progress_callback, "transcoding", 8, "正在校验音频指纹并检查人声缓存...")
        t0 = time.perf_counter()
        audio_sha = _sha256_file(audio_p)
        cache_key = f"{audio_sha[:16]}_{preset if separate_vocals else 'raw'}"
        cached_vocals_wav = cfg.vocals_cache_dir / f"{cache_key}.wav"

        cache_hit = cached_vocals_wav.is_file() and cached_vocals_wav.stat().st_size > 4096
        duration_sec: float

        if cache_hit:
            duration_sec = float(sf.info(str(cached_vocals_wav)).duration)
            timing.transcodeSec = time.perf_counter() - t0
            _emit(
                progress_callback,
                "separating",
                52,
                f"命中人声缓存（{cache_key}），跳过转码与人声分离阶段",
            )
        else:
            with tempfile.TemporaryDirectory(prefix="transcode_") as tmp_dir:
                clean_wav = Path(tmp_dir) / "clean.wav"
                _emit(progress_callback, "transcoding", 15, "正在使用 FFmpeg 清理元信息并转码为标准 WAV...")
                duration_sec = transcode_to_clean_wav(
                    audio_p,
                    clean_wav,
                    cfg.ffmpeg_bin,
                    channels=2,
                    sample_rate=44100,
                    cancel_token=cancel_token,
                )
                timing.transcodeSec = time.perf_counter() - t0
                _check_cancel("separating")

                if separate_vocals:
                    _emit(
                        progress_callback,
                        "separating",
                        30,
                        f"正在使用 {PRESET_MODELS[preset]['label']} 提取干声...",
                    )
                    t_sep = time.perf_counter()
                    sep_peak = separate_vocals_cached(
                        clean_wav,
                        cached_vocals_wav,
                        preset,
                        cfg,
                        cancel_token=cancel_token,
                    )
                    timing.separateSec = time.perf_counter() - t_sep
                    if sep_peak is not None and sep_peak > 0:
                        vram_peaks.append(sep_peak)
                    smi_mb = _probe_nvidia_smi_used_mb()
                    if smi_mb is not None:
                        vram_peaks.append(smi_mb)
                    _emit(progress_callback, "separating", 55, "人声分离完成并已写入缓存，显存已清理")
                else:
                    _emit(progress_callback, "separating", 50, "已关闭人声分离，直接使用干净 WAV 进行对齐")
                    tmp_target = cached_vocals_wav.with_suffix(".wav.tmp")
                    shutil.copy2(clean_wav, tmp_target)
                    os.replace(tmp_target, cached_vocals_wav)

        _check_cancel("aligning")

        if offset_sec >= max(0.0, duration_sec - 0.5):
            raise ValueError(
                f"offsetSec ({offset_sec:.2f}s) 超出音频有效时长 ({duration_sec:.2f}s)"
            )

        # Step 3: Strategy dispatch (lrc_anchor / whisper_tifa / tifa_global)
        strategy_used = align_strategy
        strategy_note: Optional[str] = None
        whisper_info: Optional[Dict[str, Any]] = None
        external_mismatch_reason: Optional[str] = None
        raw_lines: List[Dict[str, Any]] = []
        skipped_tokens_count = 0
        expected_tokens = 0

        if refine_from_line is not None and input_mode == "lrc":
            # Explicit progressive repair: lock lines [0 .. lock_count-1] at 0.00s shift,
            # and re-align [lock_count .. n-1] freely from the last locked anchor to song end.
            lock_count = refine_from_line - 1
            n_lines = len(prepared_lines)

            locked_raw: List[Dict[str, Any]] = []
            last_locked_t: Optional[float] = None
            for idx in range(lock_count):
                pl = prepared_lines[idx]
                t_b = float(pl.anchorSec) if pl.anchorSec is not None else (last_locked_t if last_locked_t is not None else offset_sec)
                if last_locked_t is not None and t_b < last_locked_t:
                    t_b = last_locked_t
                last_locked_t = t_b
                locked_raw.append(
                    {
                        "text": pl.displayText,
                        "sungText": pl.sungText,
                        "beginSec": t_b,
                        "endSec": min(duration_sec, t_b + 4.0),
                        "lastTokenBeginSec": t_b,
                        "lastTokenEndSec": min(duration_sec, t_b + 4.0),
                    }
                )
            for idx in range(lock_count - 1):
                nxt_b = float(locked_raw[idx + 1]["beginSec"])
                cur_b = float(locked_raw[idx]["beginSec"])
                locked_raw[idx]["endSec"] = max(cur_b + 0.3, min(nxt_b, cur_b + 8.0))
                locked_raw[idx]["lastTokenEndSec"] = locked_raw[idx]["endSec"]

            # Include the last locked line as a vocal nail so TIFA knows where the suffix begins,
            # then restore its exact locked timestamp after alignment.
            has_nail = lock_count > 0 and prepared_lines[lock_count - 1].anchorSec is not None
            tail_start_idx = (lock_count - 1) if has_nail else lock_count
            tail_prepared = prepared_lines[tail_start_idx:]
            tail_audio_start = (
                max(offset_sec, float(prepared_lines[lock_count - 1].anchorSec) - 0.5)
                if has_nail
                else (max(offset_sec, last_locked_t) if last_locked_t is not None else offset_sec)
            )
            tail_window = AnchorWindow(
                line_start=0,
                line_end=len(tail_prepared),
                win_start_sec=tail_audio_start,
                win_end_sec=duration_sec,
                anchor_starts=[tail_audio_start] * len(tail_prepared),
                anchor_ends=[min(duration_sec, tail_audio_start + 3.0)] * len(tail_prepared),
            )
            strategy_used = "lrc_anchor"
            strategy_note = (
                f"已锁定前 {lock_count} 句（0s 改动），从第 {refine_from_line} 句起"
                f"（音频 {tail_audio_start:.2f}s–{duration_sec:.2f}s）使用 TIFA 重新对齐后续 {n_lines - lock_count} 句"
            )
            _emit(progress_callback, "aligning", 65, strategy_note)
            t_align = time.perf_counter()
            tail_raw, skipped_tokens_count, expected_tokens = run_windowed_tifa_alignment(
                cached_vocals_wav,
                tail_prepared,
                [tail_window],
                language,
                cfg,
                cancel_token=cancel_token,
            )
            timing.alignSec = time.perf_counter() - t_align
            _clear_cuda_cache()

            suffix_raw = tail_raw[1:] if has_nail else tail_raw
            if lock_count > 0 and suffix_raw:
                first_suf_b = float(suffix_raw[0]["beginSec"])
                last_lk_b = float(locked_raw[-1]["beginSec"])
                locked_raw[-1]["endSec"] = max(last_lk_b + 0.3, min(first_suf_b, last_lk_b + 8.0))
                locked_raw[-1]["lastTokenEndSec"] = locked_raw[-1]["endSec"]
            raw_lines = locked_raw + suffix_raw

        elif align_strategy == "lrc_anchor":
            raw_anchors = [pl.anchorSec for pl in prepared_lines]
            cleaned_anchors, trusted_flags = _clean_lrc_anchors(raw_anchors, duration_sec, offset_sec)
            trusted_count = sum(1 for f in trusted_flags if f)
            cleared_count = len(prepared_lines) - trusted_count
            distinct_anchors = len({round(t, 1) for t in cleaned_anchors if t is not None})

            if input_mode != "lrc" or trusted_count < 2 or distinct_anchors < 2:
                strategy_used = "tifa_global"
                strategy_note = (
                    f"LRC 有效可信锚点不足（mode={input_mode}, 可信 {trusted_count}/{len(prepared_lines)} 行），"
                    "已自动安全回退至 TIFA 全局对齐"
                )
                _emit(progress_callback, "aligning", 62, strategy_note)
            else:
                windows = _build_lrc_repair_windows(
                    prepared_lines,
                    cleaned_anchors,
                    trusted_flags,
                    duration_sec,
                    offset_sec,
                )
                _emit(
                    progress_callback,
                    "aligning",
                    65,
                    f"已保留 {trusted_count} 句可信锚点、清零 {cleared_count} 句异常锚点，分 {len(windows)} 窗运行 TIFA 精修...",
                )
                t_align = time.perf_counter()
                raw_lines, skipped_tokens_count, expected_tokens = run_windowed_tifa_alignment(
                    cached_vocals_wav,
                    prepared_lines,
                    windows,
                    language,
                    cfg,
                    cancel_token=cancel_token,
                )
                timing.alignSec = time.perf_counter() - t_align
                _clear_cuda_cache()

                reverted_count = _apply_trusted_anchor_guard(
                    raw_lines,
                    cleaned_anchors,
                    trusted_flags,
                    duration_sec,
                    max_shift_sec=LRC_TRUSTED_GUARD_SEC,
                )
                strategy_note = (
                    f"LRC 精修分 {len(windows)} 窗完成（可信锚点 {trusted_count} 句、自动清零重跑 {cleared_count} 句、"
                    f"触发 ±{LRC_TRUSTED_GUARD_SEC:.2f}s 护栏保底 {reverted_count} 句）"
                )

        elif align_strategy == "whisper_tifa":
            _check_cancel("whisper_anchoring")
            t_wh = time.perf_counter()
            wh_out = run_whisper_anchoring(
                cached_vocals_wav,
                prepared_lines,
                language,
                offset_sec,
                duration_sec,
                cfg,
                cancel_check=_check_cancel,
                progress_callback=progress_callback,
            )
            timing.whisperSec = time.perf_counter() - t_wh
            if wh_out.vramPeakMb is not None and wh_out.vramPeakMb > 0:
                vram_peaks.append(wh_out.vramPeakMb)
            external_mismatch_reason = wh_out.mismatchReason

            min_matched_lines = max(2, int(len(prepared_lines) * 0.2))
            if wh_out.matchedLineCount >= min_matched_lines:
                windows = _build_anchor_windows(
                    prepared_lines,
                    wh_out.anchorStarts,
                    wh_out.anchorEnds,
                    duration_sec,
                    offset_sec,
                    pad_sec=3.0,
                )
                whisper_info = {
                    "segmentCount": len(wh_out.segments),
                    "matchedLineCount": wh_out.matchedLineCount,
                    "overlapRatio": round(wh_out.overlapRatio, 4),
                    "detectedLanguage": wh_out.detectedLanguage,
                    "windowCount": len(windows),
                }
                strategy_note = (
                    f"Whisper 提取 {len(wh_out.segments)} 段语音，命中 {wh_out.matchedLineCount}/{len(prepared_lines)} 句"
                    f"（重合度 {wh_out.overlapRatio:.1%}），切分 {len(windows)} 窗送入 TIFA 精细收口"
                )
                _emit(
                    progress_callback,
                    "aligning",
                    75,
                    f"Whisper 显存已释放，正在对 {len(windows)} 个锚点窗口运行 TIFA 精细收口...",
                )
                t_align = time.perf_counter()
                raw_lines, skipped_tokens_count, expected_tokens = run_windowed_tifa_alignment(
                    cached_vocals_wav,
                    prepared_lines,
                    windows,
                    language,
                    cfg,
                    cancel_token=cancel_token,
                )
                timing.alignSec = time.perf_counter() - t_align
                _clear_cuda_cache()
            else:
                # Fallback: still use Whisper's first vocal start as smart intro offset if available
                smart_offset = offset_sec
                if wh_out.segments:
                    first_vocal = max(offset_sec, wh_out.segments[0].start - 1.5)
                    if first_vocal < duration_sec - 3.0:
                        smart_offset = first_vocal
                whisper_info = {
                    "segmentCount": len(wh_out.segments),
                    "matchedLineCount": wh_out.matchedLineCount,
                    "overlapRatio": round(wh_out.overlapRatio, 4),
                    "detectedLanguage": wh_out.detectedLanguage,
                    "windowCount": 0,
                }
                strategy_used = "tifa_global"
                strategy_note = (
                    f"Whisper 锚点命中率偏低（{wh_out.matchedLineCount}/{len(prepared_lines)} 句，重合度 {wh_out.overlapRatio:.1%}），"
                    f"已借用人声起始点（{smart_offset:.1f}s）回退至 TIFA 全局对齐"
                )
                _emit(progress_callback, "aligning", 74, strategy_note)
                t_align = time.perf_counter()
                raw_lines, skipped_tokens_count, expected_tokens = run_tifa_alignment(
                    cached_vocals_wav,
                    prepared_lines,
                    language,
                    smart_offset,
                    cfg,
                    cancel_token=cancel_token,
                )
                timing.alignSec = time.perf_counter() - t_align
                _clear_cuda_cache()

        if strategy_used == "tifa_global" and not raw_lines:
            _emit(
                progress_callback,
                "aligning",
                65,
                f"正在运行 TIFA 全局强制对齐（语种={language}, 偏移={offset_sec:.2f}s）...",
            )
            t_align = time.perf_counter()
            raw_lines, skipped_tokens_count, expected_tokens = run_tifa_alignment(
                cached_vocals_wav,
                prepared_lines,
                language,
                offset_sec,
                cfg,
                cancel_token=cancel_token,
            )
            timing.alignSec = time.perf_counter() - t_align
            _clear_cuda_cache()

        _check_cancel("postprocessing")

        # Step 4: Post-processing & health report (+ automatic interlude self-healing for global mode)
        _emit(progress_callback, "postprocessing", 84, "正在进行重叠修复、尾音截断与听感健康度体检...")
        t_post = time.perf_counter()
        processed_lines, overlaps_fixed, tails_trimmed = postprocess_lines(
            raw_lines,
            audio_duration_sec=duration_sec,
        )
        health_report = evaluate_health_report(
            processed_lines,
            overlaps_fixed=overlaps_fixed,
            tails_trimmed=tails_trimmed,
            skipped_tokens_count=skipped_tokens_count,
            total_tokens_count=expected_tokens,
            external_mismatch_reason=external_mismatch_reason,
        )

        # Auto-recovery for long instrumental interludes where single-pass TIFA stalls
        if strategy_used == "tifa_global":
            stretch_idx = next(
                (
                    i
                    for i in range(len(raw_lines) - 1)
                    if (float(raw_lines[i]["endSec"]) - float(raw_lines[i]["beginSec"])) >= 18.0
                ),
                None,
            )
            if stretch_idx is not None:
                _check_cancel("aligning")
                s_begin = float(raw_lines[stretch_idx]["beginSec"])
                s_end = float(raw_lines[stretch_idx]["endSec"])
                cut_sec = min(s_begin + 8.0, s_end - 8.0)
                suffix_prepared = prepared_lines[stretch_idx + 1 :]
                if suffix_prepared and cut_sec > s_begin + 1.0 and cut_sec < duration_sec - 2.0:
                    _emit(
                        progress_callback,
                        "aligning",
                        88,
                        f"检测到第 {stretch_idx + 1} 句跨间奏超长拉伸，正在自动局部重对齐后半段...",
                    )
                    try:
                        t_rec = time.perf_counter()
                        rec_suffix, rec_skipped, rec_expected = run_tifa_alignment(
                            cached_vocals_wav,
                            suffix_prepared,
                            language,
                            cut_sec,
                            cfg,
                            cancel_token=cancel_token,
                        )
                        timing.alignSec += time.perf_counter() - t_rec
                        _clear_cuda_cache()

                        if rec_suffix and float(rec_suffix[0]["beginSec"]) > s_begin + 1.0:
                            spliced_raw = list(raw_lines[: stretch_idx + 1])
                            spliced_raw[stretch_idx] = dict(spliced_raw[stretch_idx])
                            spliced_raw[stretch_idx]["endSec"] = min(
                                cut_sec,
                                float(rec_suffix[0]["beginSec"]) - 0.1,
                            )
                            spliced_raw.extend(rec_suffix)

                            cand_lines, cand_ov, cand_tr = postprocess_lines(
                                spliced_raw,
                                audio_duration_sec=duration_sec,
                            )
                            cand_health = evaluate_health_report(
                                cand_lines,
                                overlaps_fixed=cand_ov,
                                tails_trimmed=cand_tr,
                                skipped_tokens_count=min(skipped_tokens_count, rec_skipped),
                                total_tokens_count=max(expected_tokens, rec_expected),
                                external_mismatch_reason=external_mismatch_reason,
                            )
                            if cand_health.badScore < health_report.badScore:
                                processed_lines = cand_lines
                                health_report = cand_health
                    except JobCancelledError:
                        raise
                    except Exception:
                        pass

        _check_cancel("postprocessing")
        aligned_lrc = format_aligned_lrc(processed_lines)
        timing.postprocessSec = time.perf_counter() - t_post
        timing.totalSec = time.perf_counter() - t_total_start

        _emit(progress_callback, "completed", 100, "对齐与体检全部完成")

        return AlignResult(
            alignedLrcRaw=aligned_lrc,
            lines=processed_lines,
            healthReport=health_report,
            cacheKey=cache_key,
            vocalsPath=str(cached_vocals_wav),
            durationSec=duration_sec,
            cacheHit=cache_hit,
            separateVocals=separate_vocals,
            preset=preset,
            language=language,
            offsetSec=offset_sec,
            inputMode=input_mode,
            alignStrategy=align_strategy,
            strategyUsed=strategy_used,
            strategyNote=strategy_note,
            whisperInfo=whisper_info,
            timing=timing,
            vramPeakMb=max(vram_peaks) if vram_peaks else None,
            preprocessedInfo=preprocessed_info,
        )
    except JobCancelledError:
        _clear_cuda_cache()
        raise


def _cli() -> None:
    parser = argparse.ArgumentParser(description="Standalone vocal separation + TIFA forced alignment CLI")
    parser.add_argument("--audio", required=True, help="Path to audio file (.mp3/.wav/.m4a/.flac)")
    parser.add_argument("--lyrics", required=True, help="Path to lyrics .txt or .lrc file")
    parser.add_argument("--no-separate", action="store_true", help="Skip vocal separation")
    parser.add_argument("--preset", choices=list(PRESET_MODELS.keys()), default="fast")
    parser.add_argument("--language", choices=list(SUPPORTED_LANGUAGES.keys()), default="zh")
    parser.add_argument("--offset", type=float, default=0.0, help="Intro offset in seconds")
    parser.add_argument("--input-mode", choices=list(INPUT_MODES), default="txt")
    parser.add_argument("--strategy", choices=list(ALIGN_STRATEGIES), default="tifa_global")
    parser.add_argument("--refine-from-line", type=int, default=None, help="1-based line index to lock prefix and re-align from")
    parser.add_argument("--out-lrc", default="", help="Optional path to save aligned .lrc")
    parser.add_argument("--out-json", default="", help="Optional path to save full JSON result")
    args = parser.parse_args()

    lyrics_text = Path(args.lyrics).read_text(encoding="utf-8")

    def on_progress(stage: str, progress: int, message: str) -> None:
        print(f"[{progress:3d}%] ({stage}) {message}", flush=True)

    result = run_alignment_pipeline(
        args.audio,
        lyrics_text,
        separate_vocals=not args.no_separate,
        preset=args.preset,
        language=args.language,
        offset_sec=args.offset,
        input_mode=args.input_mode,
        align_strategy=args.strategy,
        refine_from_line=args.refine_from_line,
        progress_callback=on_progress,
    )

    if args.out_lrc:
        Path(args.out_lrc).write_text(result.alignedLrcRaw, encoding="utf-8")
    if args.out_json:
        Path(args.out_json).write_text(
            json.dumps(result.to_api_dict(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    else:
        print(json.dumps(result.to_api_dict(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    _cli()

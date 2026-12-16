"""Lyrics normalization, post-processing, and 5-metric health diagnostics."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional, Tuple

LRC_TIMESTAMP_RE = re.compile(r"\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]")
LRC_META_TAG_RE = re.compile(
    r"^\[(ti|ar|al|by|offset|re|ve|length|id|hash|kana|sign|qq|total):.*\]$",
    re.IGNORECASE,
)
PLACEHOLDER_ONLY_RE = re.compile(
    r"^[\s♪♫♬♩🎵🎶~～—–\-_=….,，。!！?？:：;；/\\|·•*+()（）\[\]【】'\"`]+$"
)
CJK_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff]")
HAN_RE = re.compile(r"[\u4e00-\u9fff]")
KANA_RE = re.compile(r"[\u3040-\u30ff]")
HANGUL_RE = re.compile(r"[\uac00-\ud7af]")
LATIN_RE = re.compile(r"[A-Za-z]")
WORD_CHAR_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7afA-Za-z0-9]")
TOKEN_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]|[A-Za-z0-9']+")

ZH_CREDIT_RE = re.compile(
    r"^(作词|作曲|编曲|制作人|吉他|贝斯|鼓手?|键盘|和声|混音|母带|录音|监制|弦乐|长号|小号|萨克斯|童声|中文词|词|曲|演唱|原唱|翻唱|统筹|出品|发行|版权|本歌曲已获|未经著作权|鸣谢|OP|SP)\s*[:：\-—]",
    re.IGNORECASE,
)
EN_CREDIT_RE = re.compile(
    r"^(written\s+by|produced\s+by|composed\s+by|arranged\s+by|lyrics?\s+by|mixed\s+by|mastered\s+by|recorded\s+by|vocals?\s+by|performed\s+by|music\s+by|lyricist|composer|arranger|producer|copyright|all\s+rights\s+reserved|©|℗)\b",
    re.IGNORECASE,
)
# Leading duet/chorus speaker tags (e.g. 男： / 女: / 合： / 合唱： / 男声： / 女声： / 齐唱： / 【男】 / (女) / 【合】)
SPEAKER_PREFIX_RE = re.compile(
    r"^(?:"
    r"(?:男女合|男合|女合|男声|女声|合唱|齐唱|男|女|合)\s*[:：]\s*"
    r"|"
    r"[【\[（(]\s*(?:男女合|男合|女合|男声|女声|合唱|齐唱|男|女|合)\s*[】\]）)]\s*"
    r")"
)


@dataclass
class PreparedLyricLine:
    sungText: str
    translation: Optional[str] = None
    anchorSec: Optional[float] = None
    speakerPrefix: Optional[str] = None

    @property
    def displayText(self) -> str:
        base = f"{self.speakerPrefix or ''}{self.sungText}"
        if self.translation:
            return f"{base} / {self.translation}"
        return base


@dataclass
class PreprocessedInfo:
    rawLineCount: int
    alignedLineCount: int
    creditsRemovedCount: int
    translationsStrippedCount: int
    bilingualMode: str = "none"  # "none" | "inline" | "interleaved" | "mixed"
    lrcAnchorCount: int = 0
    speakerPrefixesStrippedCount: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class LyricLine:
    index: int
    beginSec: float
    endSec: float
    text: str
    issues: List[str] = field(default_factory=list)
    sungText: Optional[str] = field(default=None, repr=False)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "index": self.index,
            "beginSec": round(self.beginSec, 3),
            "endSec": round(self.endSec, 3),
            "text": self.text,
            "issues": list(self.issues),
        }


@dataclass
class HealthReport:
    totalLines: int
    badScore: int
    zeroStartCount: int
    early3Count: int
    introSqueeze: bool
    teleportCount: int
    stretchCount: int
    overlapCount: int
    overlapsFixedCount: int
    tailsTrimmedCount: int
    skippedTokensCount: int
    skippedRatio: float
    mismatchWarning: bool
    mismatchReason: Optional[str]
    summary: str

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["skippedRatio"] = round(self.skippedRatio, 4)
        return d


def fmt_lrc_timestamp(sec: float) -> str:
    sec = max(0.0, float(sec))
    minutes = int(sec // 60)
    rem = sec - minutes * 60
    return f"[{minutes:02d}:{rem:05.2f}]"


def cjk_len(text: str) -> int:
    return len(CJK_RE.findall(text))


def tokenize_lyric_line(text: str) -> List[str]:
    return TOKEN_RE.findall(text)


def is_credit_line(text: str) -> bool:
    s = text.strip()
    if not s:
        return False
    return bool(ZH_CREDIT_RE.match(s) or EN_CREDIT_RE.match(s))


def extract_speaker_prefix(text: str) -> Tuple[Optional[str], str]:
    """
    Extract leading duet/chorus speaker prefix (e.g. '男：', '女:', '合：', '合唱：',
    '男声：', '女声：', '齐唱：', '【男】', '(男)', '【女】', '【合】') without
    touching ordinary colons inside lyric sentences.
    Returns (prefix_or_None, remaining_sung_text).
    """
    m = SPEAKER_PREFIX_RE.match(text)
    if not m:
        return None, text
    rest = text[m.end() :].strip()
    if not rest:
        return None, text
    return m.group(0), rest


def _is_zh_translation_candidate(text: str) -> bool:
    """True when text is predominantly Chinese Han without Japanese kana or Korean hangul."""
    if KANA_RE.search(text) or HANGUL_RE.search(text):
        return False
    han = len(HAN_RE.findall(text))
    if han < 2:
        return False
    total = max(1, len(WORD_CHAR_RE.findall(text)))
    return (han / total) >= 0.65


def _is_foreign_vocal_line(text: str) -> bool:
    """True when text is predominantly non-Chinese (Japanese, Korean, or English/Latin)."""
    if KANA_RE.search(text) or HANGUL_RE.search(text):
        return True
    latin = len(LATIN_RE.findall(text))
    if latin < 2:
        return False
    total = max(1, len(WORD_CHAR_RE.findall(text)))
    return (latin / total) >= 0.55


def _split_inline_bilingual(line: str) -> Tuple[str, Optional[str]]:
    """
    Split '外文 / 中文翻译' or '外文 | 中文翻译' into (sungText, translation).
    Avoids splitting ordinary English slashes like 'you/me' or 'rock/roll'.
    """
    for sep in (" / ", " ／ ", " | ", " ｜ ", "／", "｜", "/", "|"):
        if sep not in line:
            continue
        left, right = line.split(sep, 1)
        left_s, right_s = left.strip(), right.strip()
        if not left_s or not right_s:
            continue
        # Right side must look like a Chinese translation (not English/kana)
        if not _is_zh_translation_candidate(right_s):
            continue
        # Left side must be foreign, OR separator had explicit spacing (' / ', ' | ')
        if _is_foreign_vocal_line(left_s) or sep in (" / ", " ／ ", " | ", " ｜ "):
            return left_s, right_s
    return line.strip(), None


def normalize_lyrics_text(raw_lyrics: str) -> List[str]:
    """Convert raw plain text or LRC content into clean non-empty lyric lines."""
    lines: List[str] = []
    for raw_line in raw_lyrics.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        stripped = raw_line.strip()
        if not stripped:
            continue
        if LRC_META_TAG_RE.match(stripped):
            continue
        cleaned = LRC_TIMESTAMP_RE.sub("", stripped).strip()
        if not cleaned:
            continue
        lines.append(cleaned)
    return lines


def preprocess_lyrics(
    raw_lyrics: str,
    *,
    strip_credits: bool = True,
    strip_bilingual: bool = True,
) -> Tuple[List[PreparedLyricLine], PreprocessedInfo]:
    """
    Clean raw plain-text or LRC lyrics for TIFA alignment:
    1. Strip LRC timestamps & meta tags ([ti:], [ar:], ...).
    2. Remove non-sung credit/attribution lines (作词/作曲/Written by/Produced by/...).
    3. Separate inline bilingual lines ('外文 / 中文翻译').
    4. Detect and strip interleaved Chinese translation lines for non-Chinese songs
       (without harming Chinese-lead or genuine zh+en mixed songs).
    Returns: (prepared_lines, preprocessed_info)
    """
    raw_entries: List[Tuple[Optional[float], str]] = []
    for raw_line in raw_lyrics.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        stripped = raw_line.strip()
        if not stripped or LRC_META_TAG_RE.match(stripped):
            continue
        ts_match = LRC_TIMESTAMP_RE.search(stripped)
        ts_sec: Optional[float] = None
        if ts_match:
            ts_sec = int(ts_match.group(1)) * 60 + float(ts_match.group(2))
        cleaned = LRC_TIMESTAMP_RE.sub("", stripped).strip()
        if not cleaned or PLACEHOLDER_ONLY_RE.match(cleaned):
            continue
        raw_entries.append((ts_sec, cleaned))

    raw_line_count = len(raw_entries)
    credits_removed = 0
    filtered_entries: List[Tuple[Optional[float], str]] = []
    for ts_sec, text in raw_entries:
        if strip_credits and is_credit_line(text):
            credits_removed += 1
            continue
        filtered_entries.append((ts_sec, text))

    # Fallback: never strip everything if user only supplied credit-like lines
    if not filtered_entries and raw_entries:
        filtered_entries = list(raw_entries)
        credits_removed = 0

    inline_stripped = 0
    interleaved_stripped = 0
    speaker_prefixes_stripped = 0

    # Step 3: Speaker prefix extraction & inline bilingual split
    staged: List[Tuple[Optional[float], Optional[str], str, Optional[str]]] = []
    for ts_sec, text in filtered_entries:
        speaker_prefix, body = extract_speaker_prefix(text)
        if speaker_prefix is not None:
            speaker_prefixes_stripped += 1
        if strip_bilingual:
            sung, trans = _split_inline_bilingual(body)
            if trans is not None:
                inline_stripped += 1
            staged.append((ts_sec, speaker_prefix, sung, trans))
        else:
            staged.append((ts_sec, speaker_prefix, body, None))

    # Step 4: Interleaved foreign + Chinese translation detection
    prepared: List[PreparedLyricLine] = []
    if strip_bilingual and len(staged) >= 4:
        unpaired_foreign = 0
        unpaired_zh = 0
        adjacent_pairs = 0
        idx = 0
        while idx < len(staged):
            _ts, _spk, sung, trans = staged[idx]
            if trans is None:
                is_f = _is_foreign_vocal_line(sung)
                is_z = _is_zh_translation_candidate(sung)
                if is_f:
                    unpaired_foreign += 1
                    if idx + 1 < len(staged) and staged[idx + 1][3] is None and _is_zh_translation_candidate(staged[idx + 1][2]):
                        adjacent_pairs += 1
                elif is_z:
                    unpaired_zh += 1
            idx += 1

        # Trigger interleaved stripping only when song is clearly foreign-lead with paired zh translations
        is_interleaved_bilingual = (
            unpaired_zh > 0
            and (
                (
                    unpaired_foreign >= 3
                    and adjacent_pairs >= 3
                    and (adjacent_pairs / unpaired_zh) >= 0.55
                    and unpaired_foreign >= unpaired_zh * 0.65
                )
                or (
                    unpaired_foreign >= 2
                    and adjacent_pairs >= 2
                    and adjacent_pairs == unpaired_zh
                )
            )
        )

        if is_interleaved_bilingual:
            i = 0
            while i < len(staged):
                ts_sec, spk, sung, trans = staged[i]
                if (
                    trans is None
                    and _is_foreign_vocal_line(sung)
                    and i + 1 < len(staged)
                    and staged[i + 1][3] is None
                    and _is_zh_translation_candidate(staged[i + 1][2])
                ):
                    anchor_sec = ts_sec if ts_sec is not None else staged[i + 1][0]
                    prepared.append(
                        PreparedLyricLine(
                            sungText=sung,
                            translation=staged[i + 1][2],
                            anchorSec=anchor_sec,
                            speakerPrefix=spk,
                        )
                    )
                    interleaved_stripped += 1
                    i += 2
                else:
                    prepared.append(
                        PreparedLyricLine(
                            sungText=sung,
                            translation=trans,
                            anchorSec=ts_sec,
                            speakerPrefix=spk,
                        )
                    )
                    i += 1
        else:
            prepared = [
                PreparedLyricLine(sungText=s, translation=t, anchorSec=ts, speakerPrefix=spk)
                for ts, spk, s, t in staged
            ]
    else:
        prepared = [
            PreparedLyricLine(sungText=s, translation=t, anchorSec=ts, speakerPrefix=spk)
            for ts, spk, s, t in staged
        ]

    if inline_stripped > 0 and interleaved_stripped > 0:
        bilingual_mode = "mixed"
    elif inline_stripped > 0:
        bilingual_mode = "inline"
    elif interleaved_stripped > 0:
        bilingual_mode = "interleaved"
    else:
        bilingual_mode = "none"

    lrc_anchor_count = sum(1 for pl in prepared if pl.anchorSec is not None)
    info = PreprocessedInfo(
        rawLineCount=raw_line_count,
        alignedLineCount=len(prepared),
        creditsRemovedCount=credits_removed,
        translationsStrippedCount=inline_stripped + interleaved_stripped,
        bilingualMode=bilingual_mode,
        lrcAnchorCount=lrc_anchor_count,
        speakerPrefixesStrippedCount=speaker_prefixes_stripped,
    )
    return prepared, info


def postprocess_lines(
    raw_lines: List[Dict[str, Any]],
    audio_duration_sec: Optional[float] = None,
) -> Tuple[List[LyricLine], int, int]:
    """
    Post-process raw aligned lines:
    1. Trim overly long interlude tails (last-token stretch >= 6s on >= 14s line, or >= 18s line).
    2. Eliminate adjacent line overlaps (endSec[i] > beginSec[i+1]).
    3. Clamp to [0, audio_duration_sec] and ensure endSec >= beginSec + 0.05.
    Returns: (processed_lines, overlaps_fixed_count, tails_trimmed_count)
    """
    processed: List[LyricLine] = []
    tails_trimmed = 0
    overlaps_fixed = 0

    for idx, item in enumerate(raw_lines):
        b = max(0.0, float(item["beginSec"]))
        e = max(b + 0.05, float(item["endSec"]))
        text = str(item["text"])
        sung_text = str(item.get("sungText") or text)
        last_tok_b = item.get("lastTokenBeginSec")
        last_tok_e = item.get("lastTokenEndSec")

        # 1. Interlude tail trimming (aligned with align_new_songs.py polish_ttml)
        if (e - b) >= 14.0 and last_tok_b is not None and last_tok_e is not None:
            if (float(last_tok_e) - float(last_tok_b)) >= 6.0:
                e = float(last_tok_b) + 2.0
                tails_trimmed += 1
        elif (e - b) >= 18.0:
            # Fallback if token span wasn't available: cap tail conservatively
            est_dur = max(4.0, min(14.0, max(cjk_len(sung_text), len(tokenize_lyric_line(sung_text))) * 0.9))
            if e - b > est_dur + 4.0:
                e = b + est_dur
                tails_trimmed += 1

        if audio_duration_sec is not None and audio_duration_sec > 0:
            b = min(b, max(0.0, audio_duration_sec - 0.05))
            e = min(e, audio_duration_sec)
            if e < b + 0.05:
                e = min(audio_duration_sec, b + 0.05)

        processed.append(LyricLine(index=idx, beginSec=b, endSec=e, text=text, issues=[], sungText=sung_text))

    # 2. Enforce non-decreasing beginSec and eliminate adjacent overlaps
    for i in range(len(processed) - 1):
        cur = processed[i]
        nxt = processed[i + 1]
        if nxt.beginSec < cur.beginSec:
            nxt.beginSec = cur.beginSec
            if nxt.endSec < nxt.beginSec + 0.05:
                nxt.endSec = nxt.beginSec + 0.05
        if cur.endSec > nxt.beginSec:
            new_end = max(cur.beginSec + 0.05, nxt.beginSec - 0.01)
            if new_end < cur.endSec:
                cur.endSec = new_end
                overlaps_fixed += 1

    return processed, overlaps_fixed, tails_trimmed


def evaluate_health_report(
    lines: List[LyricLine],
    *,
    overlaps_fixed: int = 0,
    tails_trimmed: int = 0,
    skipped_tokens_count: int = 0,
    total_tokens_count: int = 0,
    external_mismatch_reason: Optional[str] = None,
) -> HealthReport:
    """Run the 5-item listening health check and annotate per-line issues."""
    for ln in lines:
        ln.issues = []

    n = len(lines)
    zero_count = 0
    early3_count = 0
    teleport_count = 0
    stretch_count = 0
    overlap_count = 0
    intro_squeeze = False

    for i, ln in enumerate(lines):
        dur = ln.endSec - ln.beginSec

        # 1. Zero-start line (0 秒行)
        if ln.beginSec <= 0.25:
            zero_count += 1
            ln.issues.append("zero_start")

        if ln.beginSec < 3.0:
            early3_count += 1

        # 2. Intro squeeze check (开局/前奏挤句)
        if i >= 1 and i < min(8, n - 1):
            if ln.endSec < 12.0 and (lines[i + 1].beginSec - ln.endSec) >= 12.0:
                intro_squeeze = True
                if "intro_squeeze" not in ln.issues:
                    ln.issues.append("intro_squeeze")

        # 3. Teleport line (瞬移句 <= 0.4s) — evaluate on sungText so translations don't skew length
        metric_text = ln.sungText or ln.text
        tok_count = len(tokenize_lyric_line(metric_text))
        if (cjk_len(metric_text) >= 4 or tok_count >= 5) and dur <= 0.4:
            teleport_count += 1
            ln.issues.append("teleport")

        # 4. Overly stretched line (超长拉伸句 >= 20s)
        if i < n - 1 and len(metric_text) >= 3 and dur >= 20.0:
            stretch_count += 1
            ln.issues.append("long_stretch")

        # 5. Residual overlap (重叠行)
        if i < n - 1 and ln.endSec > lines[i + 1].beginSec + 1e-4:
            overlap_count += 1
            ln.issues.append("overlap")

    if early3_count >= 3:
        for ln in lines:
            if ln.beginSec < 3.0 and "intro_squeeze" not in ln.issues:
                ln.issues.append("intro_squeeze")

    bad_score = (
        (10 if intro_squeeze else 0)
        + teleport_count * 3
        + stretch_count * 4
        + zero_count * 10
        + (5 if early3_count >= 3 else 0)
        + overlap_count * 3
    )

    # Check consecutive squeezed/teleport lines for mismatch fast-screening
    max_consecutive_squeeze = 0
    cur_run = 0
    for ln in lines:
        if (ln.endSec - ln.beginSec) <= 0.45:
            cur_run += 1
            max_consecutive_squeeze = max(max_consecutive_squeeze, cur_run)
        else:
            cur_run = 0

    skipped_ratio = (
        float(skipped_tokens_count) / float(total_tokens_count)
        if total_tokens_count > 0
        else 0.0
    )

    mismatch_reasons: List[str] = []
    if external_mismatch_reason:
        mismatch_reasons.append(external_mismatch_reason)
    if skipped_ratio >= 0.15 or (skipped_tokens_count >= 25 and skipped_ratio >= 0.10):
        mismatch_reasons.append(
            f"TIFA 跳过音素/词比例偏高（{skipped_tokens_count}/{max(1, total_tokens_count)}, {skipped_ratio:.1%}）"
        )
    if max_consecutive_squeeze >= 4:
        mismatch_reasons.append(f"出现连续 {max_consecutive_squeeze} 句挤压（<=0.45s）")
    if bad_score >= 25:
        mismatch_reasons.append(f"综合异常分偏高（badScore={bad_score}）")

    mismatch_warning = len(mismatch_reasons) > 0
    mismatch_reason = (
        "疑似词曲不匹配、漏段或前奏干扰：" + "；".join(mismatch_reasons)
        if mismatch_warning
        else None
    )

    if bad_score == 0 and not mismatch_warning:
        summary = "对齐质量良好，未发现明显时间轴异常。"
    elif mismatch_warning:
        summary = mismatch_reason or "检测到疑似词曲不匹配，请检查歌词段落或尝试调整 offsetSec。"
    else:
        summary = f"已完成对齐并自动修复 {overlaps_fixed} 处重叠与 {tails_trimmed} 处长尾音，仍有轻度异常（badScore={bad_score}）建议复核。"

    return HealthReport(
        totalLines=n,
        badScore=bad_score,
        zeroStartCount=zero_count,
        early3Count=early3_count,
        introSqueeze=intro_squeeze,
        teleportCount=teleport_count,
        stretchCount=stretch_count,
        overlapCount=overlap_count,
        overlapsFixedCount=overlaps_fixed,
        tailsTrimmedCount=tails_trimmed,
        skippedTokensCount=skipped_tokens_count,
        skippedRatio=skipped_ratio,
        mismatchWarning=mismatch_warning,
        mismatchReason=mismatch_reason,
        summary=summary,
    )


def format_aligned_lrc(lines: List[LyricLine]) -> str:
    return "\n".join(f"{fmt_lrc_timestamp(ln.beginSec)}{ln.text}" for ln in lines) + ("\n" if lines else "")

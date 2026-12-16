#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EchoArchive LRC Lyrics Batch Auditor & Cleaner (Replica-Safe Edition)

Key guarantees:
  - Source personal library (e.g. D:\\APP_Convenient\\Music\\03-library) is
    STRICTLY READ-ONLY when --output-library-dir is specified.
  - Leverages _lyrics-src/<song>.lrc + <song>.t.lrc to reconstruct exact
    [mm:ss.xx]原文 / 译文 (fixing NetEase +1 timestamp shift & recovering
    dropped last-line translations).
  - Uses optional master CSV (最新-全库歌词总表-1884首.csv) language metadata
    and strict timestamp-evidence rules to prevent false merges on Chinese or
    code-switched songs.
  - Writes full per-line deletion audit logs to <output-library-dir>/_audit/:
      * removed_lines.csv  (every removed line with reason & risk level)
      * review_needed.md   (prioritized human review shortlist)

Default mode is --dry-run (no files written). Pass --apply to execute.
"""

from __future__ import annotations

import argparse
import csv
import datetime
import html
import json
import re
import shutil
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# ---------------------------------------------------------------------------
# Regex patterns
# ---------------------------------------------------------------------------

TS_TOKEN_RE = re.compile(r"\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
ID3_TAG_RE = re.compile(
    r"^\[(ti|ar|al|by|offset|re|ve|au|length|tool|sign|qq|total|id|hash|kana|language|lyric|tr):(.*)\]$",
    re.I,
)
ZERO_WIDTH_RE = re.compile(r"[\u200b\u200c\u200d\ufeff\u2060\u00ad]")
CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
MULTI_SPACE_RE = re.compile(r"[ \t\u3000]+")

PLACEHOLDER_RE = re.compile(
    r"^[\s♪♫♬♩🎵🎶~～—–\-_=….,，。!！?？:：;；/\\|·•*+()（）\[\]【】<>《》「」『』'\"`´^]+$"
)

INSTRUMENTAL_RE = re.compile(
    r"^(纯音乐[,，、\s]*(请欣赏|敬请欣赏)?|此歌曲为没有填词的纯音乐[,，、\s]*(请您欣赏|请欣赏)?|instrumental|\[instrumental\])$",
    re.I,
)

SPEAKER_MARKER_RE = re.compile(r"^[\u4e00-\u9fffA-Za-z0-9]{1,4}\s*[:：]$")

CN_CREDIT_KEY_RE = re.compile(
    r"^(?:"
    r"作词|作曲|编曲|词曲|词/曲|作词/作曲|作词作曲|编曲/混音|混音|混音助理|母带|母带后期|母带处理|母带工程师|"
    r"制作人|制作|DJ制作|出品人|监制|总策划|策划|企划|出品|发行|统筹|文案|封面|封面设计|视觉|"
    r"录音|录音室|录音棚|混音室|混音师|母带师|录音师|人声录音|人声编辑|音频编辑|修音|"
    r"吉他|电吉他|木吉他|贝斯|鼓|架子鼓|键盘|钢琴|合成器|弦乐|弦乐编写|弦乐团|小提琴|大提琴|提琴|萨克斯|长笛|笛子|二胡|古筝|琵琶|"
    r"和声|合声|和声编写|和音|伴唱|配唱|配唱制作人|主唱|演唱|原唱|翻唱|歌手|歌名|专辑|"
    r"日文作词|日文作詞|中文作词|中文填词|填词|英文作词|词作者|曲作者|"
    r"翻译|译文|译者|校对|时间轴|打轴|压制|后期|后期处理|声音设计|声乐指导|音乐总监|人声|"
    r"推广|宣发|宣传|营销|版权|版权方|鸣谢|特别鸣谢|鸣谢单位|项目统筹|艺人统筹|监制/制作人|"
    r"词|曲|编|唱|混|译|轴|OP|SP|OP/SP|S\.P|O\.P"
    r")\s*[:：/／=]\s*.+$",
    re.I,
)

EN_CREDIT_RE = re.compile(
    r"^(?:"
    r"(?:lyrics|music|words|written|composed|arranged|produced|co-produced|executive produced|"
    r"mixed|mastered|recorded|engineered|performed|sung|vocal|vocals|lead vocal|backing vocals|"
    r"guitar|bass|drums|piano|keyboard|keyboards|strings|synth|synthesizer|programming|"
    r"publisher|published|copyright|licensed|translated|translation)\s*(?:by)?\s*[:：]|"
    r"(?:written|composed|arranged|produced|mixed|mastered|lyrics|music)\s+by\b|"
    r"(?:op|sp)\s*[:：]"
    r")",
    re.I,
)

AD_COPYRIGHT_RE = re.compile(
    r"(?:"
    r"本歌曲已获|未经(?:书面)?许可|版权所有|翻录必究|仅供试听|严禁商用|"
    r"歌词编辑|歌词制作|歌词整理|歌词提供|歌词来源|歌词同步|同步歌词|"
    r"QQ音乐|网易云音乐|酷狗音乐|酷我音乐|虾米音乐|千千静听|天天动听|"
    r"LRC歌词|www\.\w+\.\w+|https?://|版权声明|发行公司|唱片公司|"
    r"all rights reserved|unauthorized|lyric(?:s)?\s+(?:by|edited|synced|provided)"
    r")",
    re.I,
)

STANDALONE_NON_SINGING_RE = re.compile(
    r"^(?:music|end|the end|outro|intro|interlude|solo|bridge|"
    r"前奏|间奏|尾奏|独奏|音乐|完|终|剧终|-+\s*end\s*-+)$",
    re.I,
)

CLEAR_CREDIT_KW = (
    "作词", "作曲", "编曲", "混音", "母带", "制作", "版权", "录音",
    "吉他", "贝斯", "和声", "弦乐", "出品", "发行", "OP", "SP",
    "小提琴", "大提琴", "钢琴", "音频编辑", "DJ制作", "歌手",
    "Written", "Produced", "Composed", "Lyrics by", "Mastered", "Publisher",
)

RE_KANA = re.compile(r"[\u3040-\u309f\u30a0-\u30ff]")
RE_HANGUL = re.compile(r"[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]")
RE_HAN = re.compile(r"[\u4e00-\u9fff]")
RE_LATIN = re.compile(r"[A-Za-z\u00c0-\u024f]")
RE_CYRILLIC = re.compile(r"[\u0400-\u04ff]")
RE_CANTONESE = re.compile(r"[咗嘅係唔佢喺啲乜嘢冇諗睇嚟畀咁嗰啱噃嘞]")


@dataclass
class LrcEntry:
    time_sec: float
    text: str
    orig_idx: int = 0
    orig_line_no: int = 0


@dataclass
class RemovedLineRecord:
    source: str
    song_id: str
    title: str
    orig_line_no: int
    time_str: str
    raw_text: str
    reason: str
    risk: str  # '低' | '中' | '高'


@dataclass
class SongAudit:
    source: str
    song_id: str
    title: str
    declared_lang: str = ""
    inferred_lang: str = ""
    duration_sec: Optional[int] = None
    orig_lines: int = 0
    clean_lines: int = 0
    changed: bool = False
    skipped_by_whitelist: bool = False
    # Counters
    non_utf8: bool = False
    had_bom: bool = False
    had_crlf: bool = False
    html_entities_fixed: int = 0
    zero_width_fixed: int = 0
    ts_normalized: int = 0
    multi_ts_expanded: int = 0
    id3_tags_removed: int = 0
    json_lines_removed: int = 0
    placeholders_removed: int = 0
    credits_removed: int = 0
    speakers_removed: int = 0
    bilingual_merged: int = 0
    bilingual_method: str = ""
    dups_removed: int = 0
    out_of_order_fixed: int = 0
    untimestamped_dropped: int = 0
    anomalies: List[str] = field(default_factory=list)
    examples: Dict[str, List[str]] = field(default_factory=lambda: defaultdict(list))
    removed_records: List[RemovedLineRecord] = field(default_factory=list)
    cleaned_text: str = ""
    original_text: str = ""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def format_ts(sec: float) -> str:
    clamped = max(0.0, sec)
    minutes = int(clamped // 60)
    rem = clamped - minutes * 60
    seconds = int(rem)
    cs = int(round((rem - seconds) * 100))
    if cs >= 100:
        cs = 99
    return f"{minutes:02d}:{seconds:02d}.{cs:02d}"


def parse_ts_match(m: re.Match) -> Optional[float]:
    mins = int(m.group(1))
    secs = int(m.group(2))
    if secs >= 60:
        return None
    frac_raw = m.group(3)
    if frac_raw is None:
        frac = 0.0
    else:
        frac = int(frac_raw.ljust(3, "0")[:3]) / 1000.0
    return round(mins * 60 + secs + frac, 2)


def clean_text_chars(text: str, audit: Optional[SongAudit] = None) -> str:
    t = text
    new_t = ZERO_WIDTH_RE.sub("", t)
    new_t = CONTROL_CHAR_RE.sub("", new_t)
    if new_t != t:
        if audit:
            audit.zero_width_fixed += 1
        t = new_t
    if "&" in t:
        unescaped = html.unescape(t)
        if unescaped != t:
            if audit:
                audit.html_entities_fixed += 1
                if len(audit.examples["html_entity"]) < 3:
                    audit.examples["html_entity"].append(f"{t[:60]} -> {unescaped[:60]}")
            t = unescaped
    t = MULTI_SPACE_RE.sub(" ", t).strip()
    return t


def is_placeholder(text: str) -> bool:
    if not text:
        return True
    return bool(PLACEHOLDER_RE.match(text))


def is_speaker_marker(text: str) -> bool:
    return bool(SPEAKER_MARKER_RE.match(text.strip()))


def is_credit_line(text: str, time_sec: float, is_head_or_tail: bool, title: str = "") -> bool:
    t = text.strip()
    if not t:
        return False
    if STANDALONE_NON_SINGING_RE.match(t):
        return True
    if AD_COPYRIGHT_RE.search(t):
        return True
    if CN_CREDIT_KEY_RE.match(t):
        return True
    if EN_CREDIT_RE.match(t):
        return True
    if is_head_or_tail and time_sec <= 5.0 and " - " in t:
        parts = t.split(" - ", 1)
        if len(parts) == 2 and len(parts[0]) <= 60 and len(parts[1]) <= 60:
            if title and (
                parts[0].strip().lower() in title.lower()
                or title.lower() in parts[0].strip().lower()
                or parts[1].strip().lower() in title.lower()
            ):
                return True
    return False


def script_counts(text: str) -> Tuple[int, int, int, int, int]:
    return (
        len(RE_KANA.findall(text)),
        len(RE_HANGUL.findall(text)),
        len(RE_HAN.findall(text)),
        len(RE_LATIN.findall(text)),
        len(RE_CYRILLIC.findall(text)),
    )


def is_already_bilingual_slash(text: str) -> bool:
    if " / " not in text:
        return False
    left, right = text.split(" / ", 1)
    lk, lh_g, lh, ll, lc = script_counts(left)
    rk, rh_g, rh, rl, rc = script_counts(right)
    left_foreign = (lk > 0) or (lh_g > 0) or (ll >= 2 and lh == 0) or (lc >= 2)
    right_zh = (rh > 0) and (rk == 0) and (rh_g == 0)
    return left_foreign and right_zh


def classify_line(text: str) -> str:
    if is_already_bilingual_slash(text):
        return "already_bilingual"
    kana, hangul, han, latin, cyr = script_counts(text)
    if kana > 0:
        return "foreign_jp"
    if hangul > 0:
        return "foreign_kr"
    if cyr >= 2 and han == 0:
        return "foreign_latin"
    if latin >= 2 and han == 0:
        return "foreign_latin"
    if han > 0 and latin == 0:
        return "zh"
    if han > 0 and latin > 0:
        if han >= latin or (han >= 3 and latin <= 4):
            return "zh"
        if latin >= han * 3 and han <= 2:
            return "foreign_latin"
        return "mixed"
    return "other"


def infer_song_language(entries: List[LrcEntry]) -> str:
    total_kana = total_hangul = total_han = total_latin = total_cyr = total_canto = 0
    for e in entries:
        txt = e.text
        if is_already_bilingual_slash(txt):
            txt = txt.split(" / ", 1)[0]
        if INSTRUMENTAL_RE.match(txt):
            continue
        k, hg, h, l, c = script_counts(txt)
        total_kana += k
        total_hangul += hg
        total_han += h
        total_latin += l
        total_cyr += c
        total_canto += len(RE_CANTONESE.findall(txt))

    total = total_kana + total_hangul + total_han + total_latin + total_cyr
    if total < 10:
        return "纯音乐/未知"
    if total_kana >= 15 or (total_kana / total >= 0.08):
        return "日语"
    if total_hangul >= 15 or (total_hangul / total >= 0.10):
        return "韩语"
    if total_cyr >= 15 or (total_cyr / total >= 0.25):
        return "其他外语"
    if (total_latin / total) >= 0.65 and total_han < 30:
        return "英语"
    if total_han >= 15:
        if total_canto >= 4 and (total_canto / max(1, total_han)) >= 0.02:
            return "粤语"
        return "国语"
    if total_latin > 0:
        return "英语"
    return "纯音乐/未知"


# ---------------------------------------------------------------------------
# Parsing raw LRC into cleaned LrcEntry list (with full deletion logging)
# ---------------------------------------------------------------------------

def parse_raw_lrc(
    raw_text: str,
    audit: SongAudit,
    keep_credits: bool = False,
    keep_speakers: bool = False,
    title: str = "",
    record_stats: bool = True,
) -> List[LrcEntry]:
    lines = raw_text.split("\n")
    if record_stats:
        audit.orig_lines = len([l for l in lines if l.strip()])

    entries: List[LrcEntry] = []
    idx = 0

    for line_no, raw_line in enumerate(lines, start=1):
        s = raw_line.strip()
        if not s:
            continue

        if s.startswith("{") and '"tx"' in s and s.endswith("}"):
            if record_stats:
                audit.json_lines_removed += 1
                audit.removed_records.append(
                    RemovedLineRecord(audit.source, audit.song_id, audit.title, line_no, "", s[:120], "netease_json", "低")
                )
            continue

        if ID3_TAG_RE.match(s):
            if record_stats:
                audit.id3_tags_removed += 1
                audit.removed_records.append(
                    RemovedLineRecord(audit.source, audit.song_id, audit.title, line_no, "", s[:120], "id3_meta_tag", "低")
                )
            continue

        pos = 0
        timestamps: List[Tuple[float, str]] = []
        while True:
            m = TS_TOKEN_RE.match(s, pos)
            if not m:
                break
            ts_val = parse_ts_match(m)
            if ts_val is not None:
                timestamps.append((ts_val, m.group(0)))
            pos = m.end()

        if not timestamps:
            if record_stats:
                cleaned = clean_text_chars(s)
                if is_credit_line(cleaned, 0.0, True, title):
                    audit.credits_removed += 1
                    audit.removed_records.append(
                        RemovedLineRecord(audit.source, audit.song_id, audit.title, line_no, "", cleaned[:120], "credit_head_tail", "低")
                    )
                elif not is_placeholder(cleaned):
                    audit.untimestamped_dropped += 1
                    audit.removed_records.append(
                        RemovedLineRecord(audit.source, audit.song_id, audit.title, line_no, "", cleaned[:120], "untimestamped", "高")
                    )
            continue

        if len(timestamps) > 1 and record_stats:
            audit.multi_ts_expanded += len(timestamps) - 1

        text_raw = s[pos:]
        text = clean_text_chars(text_raw, audit if record_stats else None)

        for ts_val, raw_tok in timestamps:
            norm_tok = f"[{format_ts(ts_val)}]"
            if raw_tok != norm_tok and record_stats:
                audit.ts_normalized += 1
            entries.append(LrcEntry(time_sec=ts_val, text=text, orig_idx=idx, orig_line_no=line_no))
            idx += 1

    filtered: List[LrcEntry] = []
    n_total = len(entries)
    for i, e in enumerate(entries):
        ts_str = format_ts(e.time_sec)
        if INSTRUMENTAL_RE.match(e.text):
            if record_stats and "INSTRUMENTAL_PLACEHOLDER" not in audit.anomalies:
                audit.anomalies.append("INSTRUMENTAL_PLACEHOLDER")
            filtered.append(e)
            continue

        if is_placeholder(e.text):
            if record_stats:
                audit.placeholders_removed += 1
                reason = "empty_placeholder" if not e.text else "symbol_placeholder"
                risk = "高" if len(e.text) > 5 else "低"
                audit.removed_records.append(
                    RemovedLineRecord(audit.source, audit.song_id, audit.title, e.orig_line_no, ts_str, e.text or "(空行)", reason, risk)
                )
            continue

        if not keep_speakers and is_speaker_marker(e.text):
            if record_stats:
                audit.speakers_removed += 1
                audit.removed_records.append(
                    RemovedLineRecord(audit.source, audit.song_id, audit.title, e.orig_line_no, ts_str, e.text, "speaker_marker", "中")
                )
            continue

        is_head_or_tail = (i < 12) or (i >= n_total - 8)
        if not keep_credits and is_credit_line(e.text, e.time_sec, is_head_or_tail, title):
            if record_stats:
                audit.credits_removed += 1
                has_clear_kw = any(k.lower() in e.text.lower() for k in CLEAR_CREDIT_KW)
                if is_head_or_tail:
                    reason = "credit_head_tail"
                    risk = "高" if (len(e.text) > 45 and not has_clear_kw) else "低"
                else:
                    reason = "credit_mid_song"
                    risk = "中" if has_clear_kw else "高"
                audit.removed_records.append(
                    RemovedLineRecord(audit.source, audit.song_id, audit.title, e.orig_line_no, ts_str, e.text[:120], reason, risk)
                )
            continue

        filtered.append(e)

    return filtered


# ---------------------------------------------------------------------------
# Bilingual Merger
# ---------------------------------------------------------------------------

def merge_from_src_and_trans(
    src_entries: List[LrcEntry],
    trans_entries: List[LrcEntry],
    audit: SongAudit,
) -> Optional[List[LrcEntry]]:
    if not src_entries or not trans_entries:
        return None

    trans_by_ts: Dict[float, List[str]] = defaultdict(list)
    for te in trans_entries:
        if is_placeholder(te.text):
            continue
        trans_by_ts[te.time_sec].append(te.text)

    used_trans_idx: Dict[float, int] = defaultdict(int)
    merged: List[LrcEntry] = []
    matched = 0

    for se in src_entries:
        t_text = None
        if se.time_sec in trans_by_ts and used_trans_idx[se.time_sec] < len(trans_by_ts[se.time_sec]):
            t_text = trans_by_ts[se.time_sec][used_trans_idx[se.time_sec]]
            used_trans_idx[se.time_sec] += 1
        else:
            for delta in (0.01, -0.01, 0.02, -0.02, 0.03, -0.03, 0.05, -0.05):
                cand = round(se.time_sec + delta, 2)
                if cand in trans_by_ts and used_trans_idx[cand] < len(trans_by_ts[cand]):
                    t_text = trans_by_ts[cand][used_trans_idx[cand]]
                    used_trans_idx[cand] += 1
                    break

        if t_text and t_text != se.text and not is_already_bilingual_slash(se.text):
            if RE_HAN.search(t_text):
                combined = f"{se.text} / {t_text}"
                merged.append(LrcEntry(time_sec=se.time_sec, text=combined, orig_idx=se.orig_idx, orig_line_no=se.orig_line_no))
                matched += 1
                if len(audit.examples["bilingual"]) < 3:
                    audit.examples["bilingual"].append(f"[{format_ts(se.time_sec)}]{combined[:90]}")
                continue
        merged.append(se)

    if matched >= 3 and (matched / max(1, len(src_entries))) >= 0.35:
        audit.bilingual_merged = matched
        audit.bilingual_method = "src+t"
        return merged
    return None


def merge_bilingual_heuristic(
    entries: List[LrcEntry],
    audit: SongAudit,
    declared_lang: str = "",
) -> List[LrcEntry]:
    """
    Strict timestamp-evidence bilingual merger:
    Requires same-timestamp OR NetEase +1 shifted-timestamp evidence to merge,
    preventing false merges on Chinese/English code-switched songs (e.g. 一点点喜欢).
    """
    if len(entries) < 4:
        return entries

    if declared_lang in ("国语", "粤语", "中文", "纯音乐"):
        return entries

    classes = [classify_line(e.text) for e in entries]
    n_foreign = sum(1 for c in classes if c.startswith("foreign_"))
    n_zh = sum(1 for c in classes if c == "zh")
    n_already = sum(1 for c in classes if c == "already_bilingual")

    if n_foreign < 3 or n_zh < 3:
        return entries
    if n_already >= n_foreign:
        return entries

    zh_to_foreign = n_zh / max(1, n_foreign)
    if zh_to_foreign > 1.65 or zh_to_foreign < 0.25:
        return entries

    back_jumps = sum(
        1 for i in range(1, len(entries)) if entries[i].time_sec < entries[i - 1].time_sec - 1.0
    )
    working = list(entries)
    if back_jumps >= 1:
        sorted_w = sorted(working, key=lambda x: (x.time_sec, x.orig_idx))
        sorted_cls = [classify_line(e.text) for e in sorted_w]
        same_ts_pairs = sum(
            1
            for i in range(len(sorted_w) - 1)
            if abs(sorted_w[i].time_sec - sorted_w[i + 1].time_sec) <= 0.05
            and (
                (sorted_cls[i].startswith("foreign_") and sorted_cls[i + 1] == "zh")
                or (sorted_cls[i] == "zh" and sorted_cls[i + 1].startswith("foreign_"))
            )
        )
        if same_ts_pairs >= 3:
            working = sorted_w
            classes = sorted_cls

    # STRICT timestamp-evidence check (anti-false-positive guardrail)
    pairable_exact_or_shift = 0
    for i in range(len(working) - 1):
        c1, c2 = classes[i], classes[i + 1]
        if c1.startswith("foreign_") and c2 == "zh":
            same_ts = abs(working[i].time_sec - working[i + 1].time_sec) <= 0.05
            shifted_ts = (
                i + 2 < len(working)
                and abs(working[i + 1].time_sec - working[i + 2].time_sec) <= 0.05
                and classes[i + 2].startswith("foreign_")
            )
            if same_ts or shifted_ts:
                pairable_exact_or_shift += 1
        elif c1 == "zh" and c2.startswith("foreign_") and abs(working[i].time_sec - working[i + 1].time_sec) <= 0.05:
            pairable_exact_or_shift += 1

    if pairable_exact_or_shift < max(3, int(n_foreign * 0.40)):
        return entries

    merged: List[LrcEntry] = []
    i = 0
    n = len(working)
    merged_count = 0
    is_jp_song = sum(1 for c in classes if c == "foreign_jp") >= 3

    while i < n:
        cur = working[i]
        c_cur = classes[i]

        if i + 1 < n:
            nxt = working[i + 1]
            c_nxt = classes[i + 1]
            same_ts = abs(cur.time_sec - nxt.time_sec) <= 0.05

            if c_cur.startswith("foreign_") and c_nxt == "zh":
                shifted = (
                    i + 2 < n
                    and abs(nxt.time_sec - working[i + 2].time_sec) <= 0.05
                )
                is_last_pair = (i + 2 == n) and (nxt.time_sec - cur.time_sec <= 12.0)
                if same_ts or shifted or is_last_pair:
                    combined = f"{cur.text} / {nxt.text}"
                    merged.append(LrcEntry(time_sec=cur.time_sec, text=combined, orig_idx=cur.orig_idx, orig_line_no=cur.orig_line_no))
                    merged_count += 1
                    if len(audit.examples["bilingual"]) < 3:
                        audit.examples["bilingual"].append(f"[{format_ts(cur.time_sec)}]{combined[:90]}")
                    i += 2
                    continue

            if c_cur == "zh" and c_nxt.startswith("foreign_") and same_ts:
                combined = f"{nxt.text} / {cur.text}"
                merged.append(LrcEntry(time_sec=nxt.time_sec, text=combined, orig_idx=cur.orig_idx, orig_line_no=cur.orig_line_no))
                merged_count += 1
                if len(audit.examples["bilingual"]) < 3:
                    audit.examples["bilingual"].append(f"[{format_ts(nxt.time_sec)}]{combined[:90]}")
                i += 2
                continue

            if is_jp_song and c_cur == "zh" and c_nxt == "zh":
                shifted = (
                    i + 2 < n
                    and abs(nxt.time_sec - working[i + 2].time_sec) <= 0.05
                    and classes[i + 2].startswith("foreign_")
                )
                if (same_ts or shifted) and cur.text != nxt.text:
                    combined = f"{cur.text} / {nxt.text}"
                    merged.append(LrcEntry(time_sec=cur.time_sec, text=combined, orig_idx=cur.orig_idx, orig_line_no=cur.orig_line_no))
                    merged_count += 1
                    i += 2
                    continue

        merged.append(cur)
        i += 1

    if merged_count > 0:
        audit.bilingual_merged = merged_count
        audit.bilingual_method = "heuristic"
    return merged


# ---------------------------------------------------------------------------
# Full Song Cleaning Pipeline
# ---------------------------------------------------------------------------

def audit_and_clean_song(
    raw_text: str,
    source: str,
    song_id: str,
    title: str,
    declared_lang: str = "",
    duration_sec: Optional[int] = None,
    keep_credits: bool = False,
    keep_speakers: bool = False,
    src_lrc_text: Optional[str] = None,
    trans_lrc_text: Optional[str] = None,
    non_utf8: bool = False,
    had_bom: bool = False,
) -> SongAudit:
    audit = SongAudit(
        source=source,
        song_id=song_id,
        title=title,
        declared_lang=declared_lang,
        duration_sec=duration_sec,
        non_utf8=non_utf8,
        had_bom=had_bom,
        original_text=raw_text,
    )

    if "\r\n" in raw_text or "\r" in raw_text:
        audit.had_crlf = True
    norm_raw = raw_text.replace("\r\n", "\n").replace("\r", "\n")

    entries = parse_raw_lrc(
        norm_raw,
        audit,
        keep_credits=keep_credits,
        keep_speakers=keep_speakers,
        title=title,
        record_stats=True,
    )

    if src_lrc_text is not None and trans_lrc_text is not None:
        src_entries = parse_raw_lrc(
            src_lrc_text.replace("\r\n", "\n").replace("\r", "\n"),
            audit,
            keep_credits=keep_credits,
            keep_speakers=keep_speakers,
            title=title,
            record_stats=False,
        )
        trans_entries = parse_raw_lrc(
            trans_lrc_text.replace("\r\n", "\n").replace("\r", "\n"),
            audit,
            keep_credits=keep_credits,
            keep_speakers=keep_speakers,
            title=title,
            record_stats=False,
        )
        paired = merge_from_src_and_trans(src_entries, trans_entries, audit)
        if paired is not None:
            entries = paired
        else:
            entries = merge_bilingual_heuristic(entries, audit, declared_lang=declared_lang)
    else:
        entries = merge_bilingual_heuristic(entries, audit, declared_lang=declared_lang)

    # Remove ghost off-by-one verbatim duplicate lines:
    # [t1]TEXT, [t2]TEXT, [t2]NEXT_TEXT -> drop [t2]TEXT
    ghost_cleaned: List[LrcEntry] = []
    gi = 0
    while gi < len(entries):
        if (
            gi + 2 < len(entries)
            and entries[gi].text == entries[gi + 1].text
            and abs(entries[gi + 1].time_sec - entries[gi + 2].time_sec) <= 0.05
            and entries[gi + 1].text != entries[gi + 2].text
        ):
            ghost_cleaned.append(entries[gi])
            audit.dups_removed += 1
            dropped = entries[gi + 1]
            audit.removed_records.append(
                RemovedLineRecord(
                    audit.source, audit.song_id, audit.title,
                    dropped.orig_line_no, format_ts(dropped.time_sec),
                    dropped.text[:120], "ghost_shifted_dup", "中",
                )
            )
            gi += 2
            continue
        ghost_cleaned.append(entries[gi])
        gi += 1
    entries = ghost_cleaned

    # Sort out-of-order timestamps stably
    ooo = sum(1 for i in range(1, len(entries)) if entries[i].time_sec < entries[i - 1].time_sec)
    if ooo > 0:
        audit.out_of_order_fixed = ooo
        entries.sort(key=lambda x: (x.time_sec, x.orig_idx))

    # Deduplicate exact (time_sec, text) pairs
    deduped: List[LrcEntry] = []
    seen_exact = set()
    for e in entries:
        key = (e.time_sec, e.text)
        if key in seen_exact:
            audit.dups_removed += 1
            audit.removed_records.append(
                RemovedLineRecord(
                    audit.source, audit.song_id, audit.title,
                    e.orig_line_no, format_ts(e.time_sec),
                    e.text[:120], "exact_dup", "中",
                )
            )
            continue
        seen_exact.add(key)
        deduped.append(e)
    entries = deduped

    # Anomaly checks
    audit.clean_lines = len(entries)
    if len(entries) == 0:
        audit.anomalies.append("NO_TIMESTAMPS")
    else:
        zero_count = sum(1 for e in entries if e.time_sec == 0.0)
        if len(entries) >= 3 and (zero_count / len(entries)) >= 0.5:
            audit.anomalies.append("ALL_ZERO_TIMESTAMPS")
        if len(entries) < 5 and "INSTRUMENTAL_PLACEHOLDER" not in audit.anomalies:
            audit.anomalies.append("FEW_LINES")

        ts_counts = Counter(e.time_sec for e in entries)
        dup_ts_diff_text = sum(1 for ts, c in ts_counts.items() if c > 1 and ts > 0.0)
        if dup_ts_diff_text >= 3:
            audit.anomalies.append(f"DUP_TS_DIFF_TEXT({dup_ts_diff_text})")

        if duration_sec and duration_sec > 30:
            last_ts = entries[-1].time_sec
            if last_ts > duration_sec + 15:
                audit.anomalies.append(f"DURATION_OVERFLOW(last={last_ts:.0f}s,dur={duration_sec}s)")
            elif duration_sec >= 60 and last_ts < duration_sec * 0.25 and last_ts > 0:
                audit.anomalies.append(f"DURATION_TOO_SHORT(last={last_ts:.0f}s,dur={duration_sec}s)")

    if audit.untimestamped_dropped >= 3:
        audit.anomalies.append(f"UNTIMESTAMPED_LINES({audit.untimestamped_dropped})")

    audit.inferred_lang = infer_song_language(entries)
    if declared_lang and audit.inferred_lang not in ("纯音乐/未知", ""):
        if declared_lang != audit.inferred_lang:
            if not (declared_lang == "其他" and audit.inferred_lang == "其他外语"):
                if not (declared_lang == "国语" and audit.inferred_lang == "粤语"):
                    audit.anomalies.append(f"LANG_MISMATCH(标:{declared_lang} vs 实:{audit.inferred_lang})")

    cleaned = "\n".join(f"[{format_ts(e.time_sec)}]{e.text}" for e in entries)
    audit.cleaned_text = cleaned
    audit.changed = (
        (cleaned != norm_raw.rstrip("\n"))
        or audit.non_utf8
        or audit.had_bom
        or audit.had_crlf
    )
    return audit


# ---------------------------------------------------------------------------
# I/O & Master CSV
# ---------------------------------------------------------------------------

def read_text_with_encoding(path: Path) -> Tuple[str, bool, bool]:
    raw_bytes = path.read_bytes()
    had_bom = raw_bytes.startswith(b"\xef\xbb\xbf")
    try:
        return raw_bytes.decode("utf-8-sig"), False, had_bom
    except UnicodeDecodeError:
        for enc in ("gb18030", "utf-16", "latin-1"):
            try:
                return raw_bytes.decode(enc), True, had_bom
            except UnicodeDecodeError:
                continue
        return raw_bytes.decode("utf-8", errors="replace"), True, had_bom


def load_master_csv_languages(csv_path: Optional[Path]) -> Dict[str, str]:
    """Return map of lrc_filename -> normalized language ('国语'/'日语'/'英语'/'韩语')."""
    if not csv_path or not csv_path.exists():
        return {}
    lang_map_norm = {"中文": "国语", "日文": "日语", "英文": "英语", "韩文": "韩语"}
    result: Dict[str, str] = {}
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lrc_name = (row.get("lrc文件名") or "").strip()
            raw_lang = (row.get("歌词语言") or "").strip()
            if lrc_name and raw_lang in lang_map_norm:
                result[lrc_name] = lang_map_norm[raw_lang]
    return result


def load_whitelist(path: Optional[Path]) -> Set[str]:
    if not path or not path.exists():
        return set()
    return {
        line.strip()
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    }


# ---------------------------------------------------------------------------
# Scanners
# ---------------------------------------------------------------------------

def scan_library(
    library_dir: Path,
    keep_credits: bool,
    keep_speakers: bool,
    lang_by_file: Dict[str, str],
    whitelist: Set[str],
) -> List[SongAudit]:
    audits: List[SongAudit] = []
    if not library_dir.exists():
        print(f"[WARN] Library dir not found: {library_dir}")
        return audits

    src_dir = library_dir / "_lyrics-src"
    lrc_files = sorted(
        p for p in library_dir.iterdir()
        if p.is_file() and p.name.endswith(".lrc") and not p.name.endswith(".t.lrc")
    )

    for p in lrc_files:
        base = p.name[:-4]
        text, non_utf8, had_bom = read_text_with_encoding(p)

        if p.name in whitelist or base in whitelist:
            audits.append(
                SongAudit(
                    source="library",
                    song_id=p.name,
                    title=base,
                    declared_lang=lang_by_file.get(p.name, ""),
                    orig_lines=len([l for l in text.splitlines() if l.strip()]),
                    clean_lines=len([l for l in text.splitlines() if l.strip()]),
                    changed=False,
                    skipped_by_whitelist=True,
                    cleaned_text=text,
                    original_text=text,
                )
            )
            continue

        src_path = src_dir / p.name
        trans_path = library_dir / f"{base}.t.lrc"
        src_text = trans_text = None
        if src_path.exists() and trans_path.exists():
            src_text, _, _ = read_text_with_encoding(src_path)
            trans_text, _, _ = read_text_with_encoding(trans_path)

        audits.append(
            audit_and_clean_song(
                raw_text=text,
                source="library",
                song_id=p.name,
                title=base,
                declared_lang=lang_by_file.get(p.name, ""),
                keep_credits=keep_credits,
                keep_speakers=keep_speakers,
                src_lrc_text=src_text,
                trans_lrc_text=trans_text,
                non_utf8=non_utf8,
                had_bom=had_bom,
            )
        )
    return audits


def scan_mock_songs(mock_path: Path, keep_credits: bool, keep_speakers: bool) -> List[SongAudit]:
    audits: List[SongAudit] = []
    if not mock_path.exists():
        return audits

    content = mock_path.read_text(encoding="utf-8")
    song_re = re.compile(
        r"id:\s*'([^']+)'[\s\S]*?title:\s*(?:'([^']+)'|\"([^\"]+)\")[\s\S]*?"
        r"language:\s*'([^']+)'[\s\S]*?durationSec:\s*(\d+)[\s\S]*?lrcRaw:\s*`([\s\S]*?)`",
        re.M,
    )
    for m in song_re.finditer(content):
        sid = m.group(1)
        title = m.group(2) or m.group(3) or sid
        lang = m.group(4)
        dur = int(m.group(5))
        raw_lrc = m.group(6)
        if sid == "song-10":
            continue
        audits.append(
            audit_and_clean_song(
                raw_text=raw_lrc,
                source="mock",
                song_id=sid,
                title=title,
                declared_lang=lang,
                duration_sec=dur,
                keep_credits=keep_credits,
                keep_speakers=keep_speakers,
            )
        )
    return audits


# ---------------------------------------------------------------------------
# Audit Writers & Replica Output
# ---------------------------------------------------------------------------

def write_audit_artifacts(audits: List[SongAudit], audit_dir: Path):
    audit_dir.mkdir(parents=True, exist_ok=True)

    # 1. removed_lines.csv
    csv_path = audit_dir / "removed_lines.csv"
    all_removed = [rec for a in audits for rec in a.removed_records]
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["数据源", "文件/曲目ID", "歌名", "原行号", "原时间戳", "被删原文", "删除原因", "风险等级"])
        for r in all_removed:
            w.writerow([r.source, r.song_id, r.title, r.orig_line_no, r.time_str, r.raw_text, r.reason, r.risk])

    # 2. review_needed.md
    high_risk = [r for r in all_removed if r.risk == "高"]
    heuristic_songs = [a for a in audits if a.bilingual_method == "heuristic"]
    anomaly_songs = [a for a in audits if a.anomalies]

    md_lines = [
        "# EchoArchive Web 歌词副本清洗审计与人工复核清单",
        "",
        f"- 生成时间：{datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        f"- 总处理曲目：{len(audits)} 首（有变更：{sum(1 for a in audits if a.changed)} 首）",
        f"- 全量删除行记录：{len(all_removed)} 条（详见同目录 `removed_lines.csv`）",
        f"- 高风险待复核删除行：**{len(high_risk)} 条**",
        f"- 启发式双语合并曲目：**{len(heuristic_songs)} 首**",
        f"- 残留时间轴/语种异常曲目：**{len(anomaly_songs)} 首**",
        "",
        "---",
        "",
        "## 一、高风险删除行（优先人工扫一眼，防误删）",
        "",
        "| 歌名 | 原行号 | 时间戳 | 原因 | 被删原文 |",
        "| --- | ---: | --- | --- | --- |",
    ]
    for r in high_risk[:200]:
        safe_txt = r.raw_text.replace("|", "\\|")
        md_lines.append(f"| {r.title} | {r.orig_line_no} | `{r.time_str}` | `{r.reason}` | {safe_txt} |")
    if len(high_risk) > 200:
        md_lines.append(f"\n> 其余 {len(high_risk) - 200} 条高风险记录请查看 `removed_lines.csv`（筛选风险等级=高）。")

    md_lines.extend([
        "",
        "---",
        "",
        "## 二、启发式双语合并曲目（无 `_lyrics-src`+`.t.lrc` 佐证，已通过时间戳铁证校验）",
        "",
        "| 歌名 | 推断语种 | 合并行数 | 抽样合并结果 |",
        "| --- | --- | ---: | --- |",
    ])
    for a in heuristic_songs:
        ex = (a.examples["bilingual"][0] if a.examples["bilingual"] else "").replace("|", "\\|")
        md_lines.append(f"| {a.title} | {a.inferred_lang} | {a.bilingual_merged} | {ex} |")

    md_lines.extend([
        "",
        "---",
        "",
        "## 三、残留异常曲目（建议后续在 `align-lab` 或人工单独处理）",
        "",
        "| 数据源 | 歌名 | 行数变化 | 异常标记 |",
        "| --- | --- | --- | --- |",
    ])
    for a in anomaly_songs:
        md_lines.append(f"| {a.source} | {a.title} | {a.orig_lines} → {a.clean_lines} | `{', '.join(a.anomalies)}` |")

    md_path = audit_dir / "review_needed.md"
    with open(md_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(md_lines) + "\n")
    print(f"[AUDIT] 已生成删除明细表: {csv_path} ({len(all_removed)} 条，高危 {len(high_risk)} 条)")
    print(f"[AUDIT] 已生成人工复核清单: {md_path}")


def summarize_audits(audits: List[SongAudit]) -> dict:
    by_source = defaultdict(list)
    for a in audits:
        by_source[a.source].append(a)
    summary = {}
    for src, items in by_source.items():
        summary[src] = {
            "total_songs": len(items),
            "songs_changed": sum(1 for a in items if a.changed),
            "placeholders_removed": sum(a.placeholders_removed for a in items),
            "songs_with_placeholders": sum(1 for a in items if a.placeholders_removed > 0),
            "bilingual_merged_lines": sum(a.bilingual_merged for a in items),
            "songs_bilingual_merged": sum(1 for a in items if a.bilingual_merged > 0),
            "songs_bilingual_src_t": sum(1 for a in items if a.bilingual_method == "src+t"),
            "songs_bilingual_heuristic": sum(1 for a in items if a.bilingual_method == "heuristic"),
            "credits_removed_lines": sum(a.credits_removed + a.json_lines_removed for a in items),
            "speakers_removed_lines": sum(a.speakers_removed for a in items),
            "id3_tags_removed": sum(a.id3_tags_removed for a in items),
            "html_entities_fixed": sum(a.html_entities_fixed for a in items),
            "zero_width_fixed": sum(a.zero_width_fixed for a in items),
            "bom_files": sum(1 for a in items if a.had_bom),
            "crlf_files": sum(1 for a in items if a.had_crlf),
            "ts_normalized_lines": sum(a.ts_normalized for a in items),
            "multi_ts_expanded": sum(a.multi_ts_expanded for a in items),
            "dups_removed": sum(a.dups_removed for a in items),
            "out_of_order_fixed": sum(a.out_of_order_fixed for a in items),
            "songs_with_anomalies": sum(1 for a in items if a.anomalies),
            "anomaly_breakdown": dict(
                Counter(re.sub(r"\(.*\)", "", an) for a in items for an in a.anomalies)
            ),
        }
    return summary


def print_console_report(summary: dict):
    print("=" * 72)
    print("EchoArchive LRC 歌词清洗汇总")
    print("=" * 72)
    for src, s in summary.items():
        print(f"\n【数据源: {src}】 共 {s['total_songs']} 首（清洗变更 {s['songs_changed']} 首）")
        print(f"  1. 占位/空行清理: {s['placeholders_removed']} 行（涉及 {s['songs_with_placeholders']} 首）")
        print(
            f"  2. 双语合并: {s['bilingual_merged_lines']} 行（涉及 {s['songs_bilingual_merged']} 首："
            f"src+t精确对齐 {s['songs_bilingual_src_t']} 首，严格启发式 {s['songs_bilingual_heuristic']} 首）"
        )
        print(
            f"  3. 署名/版权行清理: {s['credits_removed_lines']} 行，分唱标记清理: {s['speakers_removed_lines']} 行，"
            f"ID3/杂项标签: {s['id3_tags_removed']} 行"
        )
        print(
            f"  4. 编码与格式修复: BOM {s['bom_files']}，CRLF {s['crlf_files']}，"
            f"HTML实体 {s['html_entities_fixed']}，零宽字符 {s['zero_width_fixed']}，"
            f"时间戳标准化 {s['ts_normalized_lines']}，多时间戳展开 {s['multi_ts_expanded']}"
        )
        print(
            f"  5. 时间轴校验: 去重/清幽灵重句 {s['dups_removed']} 行，乱序重排 {s['out_of_order_fixed']} 处，"
            f"残留待人工复核异常曲目 {s['songs_with_anomalies']} 首 {s['anomaly_breakdown']}"
        )


def apply_replica_and_mock(
    audits: List[SongAudit],
    output_library_dir: Path,
    mock_path: Path,
    backup_dir: Path,
):
    # 1. Write ALL library .lrc files to the ISOLATED replica directory (source 03-library is NEVER touched!)
    lib_audits = [a for a in audits if a.source == "library"]
    if lib_audits:
        output_library_dir.mkdir(parents=True, exist_ok=True)
        for a in lib_audits:
            dest = output_library_dir / a.song_id
            with open(dest, "w", encoding="utf-8", newline="\n") as f:
                f.write(a.cleaned_text + "\n")
        print(f"\n[REPLICA] 已输出 {len(lib_audits)} 首规范化 LRC 至独立副本: {output_library_dir}")
        print("[SAFETY]  原个人曲库全程只读，零改动。")
        write_audit_artifacts(audits, output_library_dir / "_audit")

    # 2. Backup and update src/data/mockSongs.ts
    mock_audits = [a for a in audits if a.source == "mock" and a.changed]
    if mock_audits and mock_path.exists():
        m_backup = backup_dir / "src-data"
        m_backup.mkdir(parents=True, exist_ok=True)
        shutil.copy2(mock_path, m_backup / "mockSongs.ts")

        content = mock_path.read_text(encoding="utf-8")
        updated = 0
        for a in mock_audits:
            escaped_old = re.escape(a.original_text)
            pattern = re.compile(
                rf"(id:\s*'{re.escape(a.song_id)}'[\s\S]*?lrcRaw:\s*`){escaped_old}(`)",
                re.M,
            )
            safe_new = a.cleaned_text.replace("`", "'").replace("${", "$ {")
            content, count = pattern.subn(lambda m: m.group(1) + safe_new + m.group(2), content, count=1)
            if count > 0:
                updated += 1
        mock_path.write_text(content, encoding="utf-8")
        print(f"[APPLY] 已备份至 {m_backup} 并更新 {mock_path} ({updated} 首演示曲)")


def main():
    parser = argparse.ArgumentParser(description="EchoArchive LRC Replica Cleaner & Auditor")
    parser.add_argument("--apply", action="store_true", help="Write replica & backup-clean mockSongs.ts")
    parser.add_argument("--dry-run", action="store_true", help="Preview only (default)")
    parser.add_argument("--library-dir", default=r"D:\APP_Convenient\Music\03-library")
    parser.add_argument("--output-library-dir", default=r"D:\APP_Convenient\Music\03-library-web-lrc")
    parser.add_argument("--master-csv", default=r"c:\Users\游戏糕手灵御\Desktop\用户个人试验\最新-全库歌词总表-1884首.csv")
    parser.add_argument("--mock-songs", default="src/data/mockSongs.ts")
    parser.add_argument("--exclude-file", default="", help="Optional whitelist file (one song filename per line)")
    parser.add_argument("--keep-credits", action="store_true")
    parser.add_argument("--keep-speakers", action="store_true")
    parser.add_argument("--backup-dir", default="")
    parser.add_argument("--sources", default="library,mock")
    args = parser.parse_args()

    # Safety check: refuse to write directly into source library dir!
    if args.apply and Path(args.output_library_dir).resolve() == Path(args.library_dir).resolve():
        print("[ERROR] 安全保护触发：output-library-dir 不能与原曲库 library-dir 相同！")
        sys.exit(1)

    sources = {s.strip() for s in args.sources.split(",") if s.strip()}
    lang_by_file = load_master_csv_languages(Path(args.master_csv) if args.master_csv else None)
    whitelist = load_whitelist(Path(args.exclude_file) if args.exclude_file else None)

    audits: List[SongAudit] = []
    if "library" in sources:
        audits.extend(
            scan_library(
                Path(args.library_dir),
                keep_credits=args.keep_credits,
                keep_speakers=args.keep_speakers,
                lang_by_file=lang_by_file,
                whitelist=whitelist,
            )
        )
    if "mock" in sources:
        audits.extend(
            scan_mock_songs(
                Path(args.mock_songs),
                keep_credits=args.keep_credits,
                keep_speakers=args.keep_speakers,
            )
        )

    summary = summarize_audits(audits)
    print_console_report(summary)

    if args.apply:
        ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        backup_dir = Path(args.backup_dir) if args.backup_dir else Path(".lrc-backups") / ts
        apply_replica_and_mock(
            audits=audits,
            output_library_dir=Path(args.output_library_dir),
            mock_path=Path(args.mock_songs),
            backup_dir=backup_dir,
        )
    else:
        print("\n[DRY-RUN] 预览模式未写入任何文件。加 --apply 执行副本输出与备份清洗。")


if __name__ == "__main__":
    main()

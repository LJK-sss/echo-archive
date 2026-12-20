"""Configuration and environment discovery for the alignment engine."""

from __future__ import annotations

import importlib.util
import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Tuple


def _load_dotenv(env_path: Path | None = None) -> None:
    """Load key=value pairs from align-backend/.env into os.environ without third-party deps."""
    path = env_path or (Path(__file__).resolve().parent.parent / ".env")
    if not path.is_file():
        return
    try:
        content = path.read_text(encoding="utf-8-sig")
    except OSError:
        return
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, raw_val = line.partition("=")
        key = key.strip()
        if key.startswith("export "):
            key = key[7:].strip()
        if not key:
            continue
        val = raw_val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        os.environ.setdefault(key, val)


_load_dotenv()


# Default local paths (all overridable via environment variables for portability)
def _default_models_base() -> Path:
    drive_models = Path("/content/drive/MyDrive/echo-align-models")
    if Path("/content/drive/MyDrive").is_dir():
        return drive_models
    return Path.home() / ".cache" / "echo-align" / "models"


def _default_tifa_root() -> Path:
    env_val = os.environ.get("TIFA_ROOT")
    if env_val:
        return Path(env_val)
    return _default_models_base() / "tifa"


def _default_separator_model_dir() -> Path:
    env_val = os.environ.get("SEPARATOR_MODEL_DIR")
    if env_val:
        return Path(env_val)
    return _default_models_base() / "separator"


def _default_cache_dir() -> Path:
    env_val = os.environ.get("ALIGN_CACHE_DIR")
    if env_val:
        return Path(env_val)
    if Path("/content").is_dir():
        return Path("/content/echo-align-cache")
    return Path.home() / ".cache" / "echo-align" / "cache"


def _default_upload_dir() -> Path:
    env_val = os.environ.get("ALIGN_UPLOAD_DIR")
    if env_val:
        return Path(env_val)
    if Path("/content").is_dir():
        return Path("/content/echo-align-uploads")
    return Path.home() / ".cache" / "echo-align" / "uploads"


def _default_whisper_model_dir() -> Path:
    env_val = os.environ.get("WHISPER_MODEL_DIR")
    if env_val:
        return Path(env_val)
    return _default_models_base() / "faster-whisper-large-v3"


DEFAULT_TIFA_ROOT = _default_tifa_root()
DEFAULT_SEPARATOR_MODEL_DIR = _default_separator_model_dir()
DEFAULT_CACHE_DIR = _default_cache_dir()
DEFAULT_UPLOAD_DIR = _default_upload_dir()
DEFAULT_WHISPER_MODEL_DIR = _default_whisper_model_dir()

INPUT_MODES: Tuple[str, ...] = ("txt", "lrc")
ALIGN_STRATEGIES: Tuple[str, ...] = ("tifa_global", "lrc_anchor", "whisper_tifa")

PRESET_MODELS: Dict[str, Dict[str, str]] = {
    "fast": {
        "model_filename": os.environ.get("SEP_MODEL_FAST", "Kim_Vocal_2.onnx"),
        "label": "Fast (MDX-Net Kim_Vocal_2)",
        "description": "轻量 MDX-Net 人声分离模型，速度快、显存占用低，适合日常对齐。",
    },
    "hq": {
        "model_filename": os.environ.get(
            "SEP_MODEL_HQ",
            "model_bs_roformer_ep_317_sdr_12.9755.ckpt",
        ),
        "label": "HQ (BS-Roformer)",
        "description": "高保真 BS-Roformer 人声分离模型，去伴奏/和声更干净，耗时略长。",
    },
}

# Maps user-facing language code -> (primary TIFA -l, extended TIFA -L)
# Keep -L to "en" so zh pinyin converter does not collide with Japanese kanji (e.g. '絶').
SUPPORTED_LANGUAGES: Dict[str, Tuple[str, str]] = {
    "zh": ("zh", "en"),
    "zh+en": ("zh", "en"),
    "ja": ("ja", "en"),
    "yue": ("yue", "en"),
}


def resolve_ffmpeg_bin() -> str:
    """Locate an ffmpeg binary from env, PATH, imageio-ffmpeg, or known fallback."""
    env_bin = os.environ.get("FFMPEG_BIN")
    if env_bin and Path(env_bin).is_file():
        return env_bin

    path_bin = shutil.which("ffmpeg")
    if path_bin:
        return path_bin

    try:
        import imageio_ffmpeg  # type: ignore

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).is_file():
            return exe
    except Exception:
        pass

    if os.name != "nt":
        for candidate in ("/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg"):
            if Path(candidate).is_file():
                return candidate

    raise FileNotFoundError(
        "ffmpeg not found. Install imageio-ffmpeg, add ffmpeg to PATH, or set FFMPEG_BIN."
    )


@dataclass
class AlignConfig:
    tifa_root: Path = field(default_factory=_default_tifa_root)
    separator_model_dir: Path = field(default_factory=_default_separator_model_dir)
    cache_dir: Path = field(default_factory=_default_cache_dir)
    upload_dir: Path = field(default_factory=_default_upload_dir)
    whisper_model_dir: Path = field(default_factory=_default_whisper_model_dir)
    tifa_python: str = field(default_factory=lambda: os.environ.get("TIFA_PYTHON", ""))
    ffmpeg_bin: str = field(default_factory=resolve_ffmpeg_bin)

    @property
    def tifa_infer_script(self) -> Path:
        return self.tifa_root / "runtime" / "infer.py"

    @property
    def tifa_model_path(self) -> Path:
        return self.tifa_root / "model.pt"

    @property
    def whisper_ready(self) -> bool:
        return (
            self.whisper_model_dir.is_dir()
            and (self.whisper_model_dir / "model.bin").is_file()
            and importlib.util.find_spec("faster_whisper") is not None
        )

    def available_strategies(self) -> List[str]:
        strategies = ["tifa_global", "lrc_anchor"]
        if self.whisper_ready:
            strategies.append("whisper_tifa")
        return strategies

    @property
    def vocals_cache_dir(self) -> Path:
        return self.cache_dir / "vocals"

    @property
    def bin_dir(self) -> Path:
        return self.cache_dir / "bin"

    def ensure_dirs(self) -> None:
        self.separator_model_dir.mkdir(parents=True, exist_ok=True)
        self.vocals_cache_dir.mkdir(parents=True, exist_ok=True)
        self.upload_dir.mkdir(parents=True, exist_ok=True)

    def ensure_ffmpeg_on_path(self) -> str:
        """Ensure an executable literally named `ffmpeg.exe` (or `ffmpeg`) is on PATH."""
        src = Path(self.ffmpeg_bin)
        if not src.is_file():
            raise FileNotFoundError(f"ffmpeg binary not found: {src}")

        target_name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
        if src.name.lower() == target_name:
            bin_dir = str(src.parent)
        else:
            self.bin_dir.mkdir(parents=True, exist_ok=True)
            shim = self.bin_dir / target_name
            if not shim.is_file() or shim.stat().st_size != src.stat().st_size:
                shutil.copy2(src, shim)
                if os.name != "nt":
                    shim.chmod(0o755)
            bin_dir = str(self.bin_dir)

        cur_path = os.environ.get("PATH", "")
        if bin_dir not in cur_path.split(os.pathsep):
            os.environ["PATH"] = bin_dir + os.pathsep + cur_path
        return str(Path(bin_dir) / target_name)

#!/usr/bin/env python3
"""Build the sampled kit from Naked Drums (M3-115).

    python3 scripts/build_kit.py /path/to/WilkinsonAudio.NakedDrums

Writes `apps/web/public/kit/*.mp3` and `apps/web/src/playback/nakedDrums.json`,
the map the sample kit plays from. Needs `numpy`, `soundfile` and `lameenc`
(`pip install numpy soundfile lameenc`) and a clone of the library:

    git clone --depth 1 https://github.com/sfzinstruments/WilkinsonAudio.NakedDrums

Naked Drums is by Wilkinson Audio, CC BY 4.0. The clone is 2.5 GB of FLAC,
ten round robins and up to five velocity layers per drum per microphone. What
ships is about two megabytes: three layers, two round robins, one mono mix per
drum, each hit trimmed to what a drummer hears at a music stand.

The library's own SFZ tables name every file by a four letter code, so the map
from a drum and a stroke to its files is read off those tables and copied here
as `SOURCES`. If the library is ever updated the codes may move; run this
script and it says which files are missing.

The mix per drum is a close microphone plus a little of the overheads, which
is what a kit sounds like in a room rather than what a snare sounds like from
an inch away. Cymbals are the overheads alone, since that is where they live.

MP3 rather than Opus, which the plan said: the app is used on phones and an
iPhone will not decode Opus in an Ogg file through the Web Audio API, while
every browser decodes MP3. The encoder pads each file's front with a few
milliseconds of silence, which the kit measures off at decode time.
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

import lameenc
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "apps" / "web" / "public" / "kit"
MANIFEST = ROOT / "apps" / "web" / "src" / "playback" / "nakedDrums.json"

RATE = 44100
BITRATE_KBPS = 96
ROUND_ROBINS = ("one", "two")

CREDIT = {
    "name": "Naked Drums",
    "by": "Wilkinson Audio",
    "licence": "Creative Commons Attribution 4.0 International",
    "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
    "source": "https://github.com/sfzinstruments/WilkinsonAudio.NakedDrums",
}


@dataclass(frozen=True)
class Mic:
    """One microphone's file table for one stroke: the SFZ `file/<code>.txt`, and its weight in the mix."""

    code: str
    weight: float = 1.0


@dataclass(frozen=True)
class Sound:
    """One stroke on one drum: the mics mixed, which velocity layers of the source to keep, a length cap and a level."""

    mics: tuple[Mic, ...]
    layers: tuple[int, ...]
    """Indexes into the source's velocity list, soft to hard. A five layer source keeps 0, 2, 4."""
    seconds: float
    level: float = 1.0
    presence: float = 0.0
    """
    The stroke's own attack, everything above `PRESENCE_HZ`, mixed back in
    so that its peak is this fraction of the whole stroke's peak. A kick
    recording is almost all below 150 Hz, and a phone speaker reproduces
    nothing there, so on a phone the kick vanished: 9 dB under the snare on
    peak, 15 dB on average, measured through a 300 Hz high pass standing in
    for the speaker. A fraction rather than a gain, so a soft stroke, whose
    beater barely clicks, gets the same help as a hard one.
    """
    thump: float = 0.0
    """
    A low note under the stroke, this fraction of its peak: a sine falling
    from 220 to 90 Hz over 40 ms and gone in 150, the shell's own note an
    octave above where the recording has it. The recording's kick is nearly
    all below 60 Hz, which a phone cannot play and a desktop speaker barely
    can. The synthesised kick that everyone could hear was measured as the
    target: it is 5 dB louder than the snare over the whole band and holds
    a note between 40 and 150 Hz for a third of a second. This is that note,
    put under the real drum. On headphones it is inside the kick's sound.
    """
    sub_hz: float = 0.0
    """Trim the recording below this, gently: sub-bass nobody's speaker plays, which was setting the peak and holding the rest down."""
    limit: float = 0.0
    """
    A peak limiter, as a fraction of the stroke's own peak that the attack is
    held to. The files are normalised by peak, and once the attack is mixed
    in it is the peak, so every decibel of click cost a decibel of body. A
    limiter with a half millisecond attack and a forty millisecond release
    holds the click and lets the body and the thump come up under it, which
    is what a mix engineer does to a kick.
    """


PRESENCE_HZ = 800

L5 = (0, 2, 4)
L3 = (0, 1, 2)
L2 = (0, 1)
L1 = (0,)

# Read off the library's SFZ tables. The drum names are the app's; the codes are the library's.
# Levels: the hi-hat sits under the snare, as it does in a room. Through a phone speaker the hats
# were the loudest thing in the kit, and a kick that is level with the snare there still had to be
# heard past them.
SOURCES: dict[str, dict[str, Sound]] = {
    "kick": {"hit": Sound((Mic("TEQT"), Mic("FHW3", 0.5), Mic("H05H", 0.3)), L5, 1.2, 1.08, presence=2.0, thump=2.5, limit=0.5, sub_hz=60)},
    "snare": {
        "hit": Sound((Mic("NDOX"), Mic("1J07", 0.5), Mic("UD4F", 0.3)), L5, 1.5),
        "rimshot": Sound((Mic("1IJA"), Mic("PDJ1", 0.5), Mic("6TJD", 0.3)), L5, 1.5),
        "crossStick": Sound((Mic("94P3"), Mic("T8E0", 0.4), Mic("GMS9", 0.3)), L1, 0.8, 0.8),
    },
    "tom1": {"hit": Sound((Mic("NU9V"), Mic("K58E", 0.35)), L3, 1.8, 0.95, presence=0.2)},
    "tom2": {"hit": Sound((Mic("NHRO"), Mic("C75T", 0.35)), L3, 1.8, 0.95, presence=0.2)},
    "tom3": {"hit": Sound((Mic("ZNU9"), Mic("9AG1", 0.35)), L3, 1.8, 0.95, presence=0.2)},
    "floor": {"hit": Sound((Mic("DJ8O"), Mic("MKLJ", 0.35)), L3, 2.0, 0.95, presence=0.3)},
    "floor2": {"hit": Sound((Mic("KH0Z"), Mic("38X2", 0.35)), L3, 2.0, 0.95, presence=0.3)},
    "hihat": {
        "hit": Sound((Mic("7G28"), Mic("CWG6", 0.3)), L3, 0.6, 0.55),
        "halfOpen": Sound((Mic("W526"), Mic("6LWM", 0.3)), L3, 1.0, 0.6),
        "open": Sound((Mic("CP1T"), Mic("UFYV", 0.3)), L3, 1.6, 0.65),
    },
    "hhfoot": {"hit": Sound((Mic("3DLM"), Mic("TCLW", 0.3)), L1, 0.5, 0.4)},
    "ride": {
        "hit": Sound((Mic("ZAHP"), Mic("KXMA", 0.3)), L3, 3.0, 0.65),
        "bell": Sound((Mic("A5YV"), Mic("DJ89", 0.3)), L1, 2.5, 0.7),
    },
    "crash": {"hit": Sound((Mic("H2DR"),), L3, 3.0, 0.8), "choke": Sound((Mic("15SA"),), L1, 0.6, 0.7)},
    "crash2": {"hit": Sound((Mic("6447"),), L3, 3.0, 0.8), "choke": Sound((Mic("YVO4"),), L1, 0.6, 0.7)},
    "china": {"hit": Sound((Mic("KI3W"), Mic("6MBZ", 0.5)), L3, 2.5, 0.8)},
    "splash": {"hit": Sound((Mic("8T96"),), L2, 1.5, 0.7)},
}

# The second kick is the same drum: the library has one.
ALIASES = {"kick2": "kick"}

# How strokes stop each other: a closed hat or the pedal stops an open one, a choke stops its crash.
CHOKES: dict[str, dict[str, dict[str, object]]] = {
    "hihat": {
        "hit": {"stops": ["hihat"]},
        "halfOpen": {"stops": ["hihat"], "group": "hihat"},
        "open": {"stops": ["hihat"], "group": "hihat"},
    },
    "hhfoot": {"hit": {"stops": ["hihat"]}},
    "ride": {"hit": {"group": "ride", "stops": []}, "bell": {"group": "ride", "stops": []}},
    "crash": {"hit": {"group": "crash", "stops": []}, "choke": {"stops": ["crash"]}},
    "crash2": {"hit": {"group": "crash2", "stops": []}, "choke": {"stops": ["crash2"]}},
    "china": {"hit": {"group": "china", "stops": []}},
    "splash": {"hit": {"group": "splash", "stops": []}},
}


def read_table(data: Path, code: str) -> dict[str, str]:
    text = (data / "file" / f"{code}.txt").read_text()
    return dict(re.findall(r"#define \$(\w+) (\S+)", text))


def source_file(samples: Path, table: dict[str, str], layer: int, rr: int) -> Path:
    """The library's file for a velocity layer and a round robin: `MIC_ART_VEL_RR-CODE.flac`, codes numbered by round robin then layer."""
    vels = [table[k] for k in sorted(table) if k.startswith("VEL")]
    idx = rr * len(vels) + layer + 1
    return samples / f"{table['MIC']}_{table['ART']}_{vels[layer]}_{ROUND_ROBINS[rr]}-{table[f'CODE_{idx:02d}']}.flac"


def load_mono(path: Path) -> np.ndarray:
    x, rate = sf.read(path, dtype="float32")
    if x.ndim > 1:
        x = x.mean(axis=1)
    if rate != RATE:
        raise SystemExit(f"{path.name} is {rate} Hz; the kit is {RATE}")
    return x


def high_pass(x: np.ndarray, hz: float) -> np.ndarray:
    """Everything above `hz`, a fourth order slope, done in the frequency domain since a hit is short."""
    spectrum = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    gain = 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** 8)
    return np.fft.irfft(spectrum * gain, n=len(x)).astype(np.float32)


def gentle_high_pass(x: np.ndarray, hz: float) -> np.ndarray:
    """Everything above `hz` with a second order slope: takes the sub-bass down without a step in the sound."""
    spectrum = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    gain = 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** 4)
    return np.fft.irfft(spectrum * gain, n=len(x)).astype(np.float32)


def thump(n: int, f0: float = 220.0, f1: float = 90.0, decay_s: float = 0.15, sweep_s: float = 0.04) -> np.ndarray:
    """A falling sine with a fast decay: the low end of a kick at a pitch a small speaker can carry."""
    t = np.arange(n) / RATE
    f = f1 + (f0 - f1) * np.exp(-t / sweep_s)
    phase = 2 * np.pi * np.cumsum(f) / RATE
    return (np.sin(phase) * np.exp(-t / decay_s)).astype(np.float32)


def limiter(x: np.ndarray, fraction: float, attack_ms: float = 0.5, release_ms: float = 40.0) -> np.ndarray:
    """Holds every peak to `fraction` of the loudest, with an envelope follower rather than clipping, so the waveform keeps its shape."""
    ceiling = fraction * float(np.abs(x).max())
    attack = np.exp(-1 / (RATE * attack_ms / 1000))
    release = np.exp(-1 / (RATE * release_ms / 1000))
    magnitude = np.abs(x)
    out = np.empty_like(x)
    envelope = 0.0
    gain = 1.0
    for i in range(len(x)):
        m = float(magnitude[i])
        envelope = max(m, envelope * attack + m * (1 - attack)) if m > envelope else envelope * release
        wanted = 1.0 if envelope <= ceiling else ceiling / envelope
        gain = wanted if wanted < gain else gain + (wanted - gain) * (1 - release)
        out[i] = x[i] * gain
    return out


def trim(x: np.ndarray, seconds: float) -> np.ndarray:
    """From just before the first sound to the cap, with the tail faded so a cut never clicks."""
    peak = float(np.abs(x).max()) or 1.0
    start = int(np.argmax(np.abs(x) > peak * 0.005))
    start = max(0, start - RATE // 1000)
    x = x[start : start + int(seconds * RATE)]
    fade = max(int(RATE * 0.08), int(len(x) * 0.15))
    if len(x) > fade:
        x = x.copy()
        x[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32) ** 2
    return x


def encode(x: np.ndarray, out: Path) -> int:
    enc = lameenc.Encoder()
    enc.set_bit_rate(BITRATE_KBPS)
    enc.set_in_sample_rate(RATE)
    enc.set_channels(1)
    enc.set_quality(2)
    pcm = (np.clip(x, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    data = enc.encode(pcm) + enc.flush()
    out.write_bytes(data)
    return len(data)


def build(library: Path) -> None:
    base = library / "Wilkinson Audio" / "Naked Drums"
    data, samples = base / "Data", base / "Samples"
    if not samples.is_dir():
        raise SystemExit(f"No Samples folder under {base}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in OUT_DIR.glob("*.mp3"):
        old.unlink()

    drums: dict[str, dict] = {}
    total = 0
    missing: list[str] = []
    for drum, sounds in SOURCES.items():
        entry: dict = {"sounds": {}}
        for sound, spec in sounds.items():
            tables = [(read_table(data, m.code), m.weight) for m in spec.mics]
            rendered: list[list[np.ndarray]] = []
            for layer in spec.layers:
                rr_list: list[np.ndarray] = []
                for rr in range(len(ROUND_ROBINS)):
                    mix: np.ndarray | None = None
                    for table, weight in tables:
                        path = source_file(samples, table, layer, rr)
                        if not path.exists():
                            missing.append(path.name)
                            continue
                        x = load_mono(path) * weight
                        if mix is None:
                            mix = x
                        else:
                            n = max(len(mix), len(x))
                            mix = np.pad(mix, (0, n - len(mix))) + np.pad(x, (0, n - len(x)))
                    if mix is not None:
                        if spec.sub_hz:
                            mix = gentle_high_pass(mix, spec.sub_hz)
                        if spec.thump:
                            mix = mix + thump(len(mix)) * (spec.thump * float(np.abs(mix).max()))
                        if spec.presence:
                            attack = high_pass(mix, PRESENCE_HZ)
                            top = float(np.abs(attack).max())
                            if top > 0:
                                mix = mix + attack * (spec.presence * float(np.abs(mix).max()) / top)
                        if spec.limit:
                            mix = limiter(mix, spec.limit)
                        rr_list.append(trim(mix, spec.seconds))
                rendered.append(rr_list)
            # One gain for the whole stroke, so the soft layer stays soft against the hard one.
            loudest = max((float(np.abs(x).max()) for rr in rendered for x in rr), default=1.0) or 1.0
            gain = 0.9 * spec.level / loudest
            files: list[list[str]] = []
            for li, rr_list in enumerate(rendered):
                names: list[str] = []
                for ri, x in enumerate(rr_list):
                    name = f"{drum}-{sound}-{li + 1}{'ab'[ri]}"
                    total += encode(x * gain, OUT_DIR / f"{name}.mp3")
                    names.append(name)
                files.append(names)
            entry["sounds"][sound] = files
        if drum in CHOKES:
            entry["chokes"] = CHOKES[drum]
        drums[drum] = entry
    for alias, target in ALIASES.items():
        drums[alias] = drums[target]

    if missing:
        print(f"{len(missing)} source files missing; the library's codes may have moved:")
        for m in missing:
            print("  " + m)
        raise SystemExit(1)

    manifest = {"credit": CREDIT, "drums": drums}
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    count = sum(1 for _ in OUT_DIR.glob("*.mp3"))
    print(f"{count} files, {total / 1024 / 1024:.2f} MB, in {OUT_DIR.relative_to(ROOT)}; map in {MANIFEST.relative_to(ROOT)}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]))

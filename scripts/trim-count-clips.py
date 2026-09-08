"""Trim the room tone off the front of the counting clips, in place.

The count words under apps/web/public/counts are started on the beat, so any
silence at the front of a clip makes the word late by that much. This finds
where each word starts (the first sample over a tenth of the clip's own peak),
keeps a short pre-roll before it and fades that in over a few milliseconds so
the cut never clicks, and writes the clip back. Run it after recording new
clips; it leaves a clip alone when there is nothing to trim.

    python3 scripts/trim-count-clips.py            # trim
    python3 scripts/trim-count-clips.py --measure  # only report the lead
"""
import glob
import os
import struct
import sys
import wave

DIR = os.path.join(os.path.dirname(__file__), "..", "apps", "web", "public", "counts")
THRESHOLD = 0.1
PRE_ROLL_MS = 5
FADE_MS = 3


def onset(samples, sr):
    peak = max((abs(s) for s in samples), default=0)
    if peak == 0:
        return 0
    thr = peak * THRESHOLD
    return next((i for i, s in enumerate(samples) if abs(s) > thr), 0)


def main(measure_only):
    for path in sorted(glob.glob(os.path.join(DIR, "*.wav"))):
        with wave.open(path) as w:
            n, sr, ch, sw = w.getnframes(), w.getframerate(), w.getnchannels(), w.getsampwidth()
            params = w.getparams()
            raw = w.readframes(n)
        if sw != 2:
            print(f"{os.path.basename(path)}: {sw * 8}-bit, left alone")
            continue
        frames = list(struct.unpack("<%dh" % (n * ch), raw))
        mono = frames[::ch]
        lead = onset(mono, sr)
        keep = max(0, lead - sr * PRE_ROLL_MS // 1000)
        print(f"{os.path.basename(path):10s} lead {lead * 1000 / sr:5.1f} ms -> cut {keep * 1000 / sr:5.1f} ms")
        if measure_only or keep == 0:
            continue
        out = frames[keep * ch:]
        fade = min(sr * FADE_MS // 1000, len(out) // ch)
        for i in range(fade):
            g = i / fade
            for c in range(ch):
                out[i * ch + c] = int(out[i * ch + c] * g)
        with wave.open(path, "wb") as w:
            w.setparams(params._replace(nframes=len(out) // ch))
            w.writeframes(struct.pack("<%dh" % len(out), *out))


if __name__ == "__main__":
    main("--measure" in sys.argv)

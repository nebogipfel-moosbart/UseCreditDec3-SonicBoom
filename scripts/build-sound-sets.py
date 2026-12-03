#!/usr/bin/env python3
"""
Builds the bundled sound sets in public/sounds/ from FreePats releases (CC0 1.0).

For each set: download the release archive, read its SFZ mapping, keep one sample per
pitch zone (the layer that covers velocity 100, the first of any random alternates),
mix to mono, resample, trim, fade, normalise, and write FLAC files plus an
instrument.json manifest and the original readme with its licence text.

Needs: Python 3 with numpy and py7zr, ffmpeg. Run from the repository root:
    python3 scripts/build-sound-sets.py /path/to/download-cache
The generated files are committed, so building the app needs no network.
"""
import json
import os
import re
import subprocess
import sys
import tarfile
import urllib.request

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "sounds")

SETS = [
    {
        "id": "piano",
        "name": {"en": "Upright piano", "de": "Klavier"},
        "url": "https://freepats.zenvoid.org/Piano/UprightPianoKW/UprightPianoKW-small-SFZ+FLAC-20190703.7z",
        "page": "https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html#UprightKW",
        "author": "FreePats project: Gonzalo and Roberto (recording, editing); Kawai upright piano of Inma Martínez de Miguel",
        "sfz": "UprightPianoKW-small-20190703.sfz",
        "keys": (36, 96),  # keep zones that reach into C2..C7
        "rate": 32000,
        "seconds": 3.0,
        "fade": 0.8,
        "loop": False,
        "release": 0.25,
        "every": 2,
    },
    {
        "id": "kalimba",
        "name": {"en": "Kalimba", "de": "Kalimba"},
        "url": "https://freepats.zenvoid.org/Ethnic/Kalimba/Kalimba-SFZ-20190723.tar.xz",
        "page": "https://freepats.zenvoid.org/Ethnic/kalimba.html",
        "author": "FreePats project: Xavimart, Gonzalo, and Roberto (recording, editing)",
        "sfz": "Kalimba-20190723.sfz",
        "keys": (0, 127),
        "rate": 32000,
        "seconds": 2.2,
        "fade": 0.6,
        "loop": False,
        "release": 0.4,
        "retune": True,
    },
    {
        "id": "recorder",
        "name": {"en": "Recorder (flute)", "de": "Blockflöte"},
        "url": "https://freepats.zenvoid.org/Wind/Recorder1/Recorder-SFZ+FLAC-20201205.7z",
        "page": "https://freepats.zenvoid.org/Wind/recorder.html",
        "author": "FreePats project: Eugene Vlaskin (performance, recording), Roberto (editing)",
        "sfz": "RecorderN1-20201205.sfz",
        "keys": (0, 127),
        "rate": 32000,
        "seconds": None,  # looped: keep up to the loop end
        "fade": 0.0,
        "loop": True,
        "release": 0.12,
        "every": 2,
    },
    {
        "id": "xylophone",
        "name": {"en": "Xylophone", "de": "Xylofon"},
        "url": "https://freepats.zenvoid.org/ChromaticPercussion/Xylophone1/Xylophone-MediumMallets-SFZ+FLAC-20200706.tar.gz",
        "page": "https://freepats.zenvoid.org/ChromaticPercussion/xylophone.html",
        "author": "Versilian Studios LLC (Versilian Community Sample Library, CC0), assembled by Roberto for the FreePats project",
        "sfz": "Xylophone-MediumMallets-20200706.sfz",
        "keys": (0, 127),
        "rate": 32000,
        "seconds": 1.5,
        "fade": 0.5,
        "loop": False,
        "release": 0.3,
        "retune": True,
    },
]


def download(url, cache):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, os.path.basename(url))
    if not os.path.exists(path):
        print("downloading", url)
        urllib.request.urlretrieve(url, path)
    return path


def extract(path, cache):
    dest = os.path.join(cache, "x")
    os.makedirs(dest, exist_ok=True)
    if path.endswith(".7z"):
        import py7zr

        with py7zr.SevenZipFile(path) as z:
            z.extractall(dest)
    else:
        with tarfile.open(path) as t:
            t.extractall(dest, filter="data")
    return dest


def parse_sfz(text):
    """Regions with opcodes inherited from <global>, <master>, and <group>."""
    text = re.sub(r"//.*", "", text)
    regions, glob, group, region = [], {}, {}, None
    level = None
    for tok in re.findall(r"<\w+>|[\w$]+=[^\s<]+(?:\s+(?![\w$]+=|<)[^\s<]+)*", text):
        if tok.startswith("<"):
            if region is not None:
                regions.append({**glob, **group, **region})
                region = None
            level = tok
            if tok == "<group>" or tok == "<master>":
                group = {}
            if tok == "<region>":
                region = {}
            continue
        k, v = tok.split("=", 1)
        target = region if level == "<region>" else group if level in ("<group>", "<master>") else glob
        if target is not None:
            target[k] = v.strip()
    if region is not None:
        regions.append({**glob, **group, **region})
    return regions


def keep(r):
    if float(r.get("lorand", 0)) > 0:
        return False
    if int(r.get("seq_position", 1)) != 1:
        return False
    lo, hi = int(r.get("lovel", 1)), int(r.get("hivel", 127))
    return lo <= 100 <= hi


def decode(path, rate):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype="<f4").copy()


def measured_pitch(x, rate):
    """MIDI pitch of the strongest partial between 50 ms and 500 ms."""
    seg = x[int(0.05 * rate): int(0.5 * rate)]
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 17))
    freqs = np.fft.rfftfreq(1 << 17, 1 / rate)
    spec[freqs < 40] = 0
    peak = freqs[int(np.argmax(spec))]
    return 69 + 12 * np.log2(peak / 440)


def native_rate(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", path],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return int(out.strip())


def encode(samples, rate, path):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", "-sample_fmt", "s16", "-compression_level", "12", path],
        input=samples.astype("<f4").tobytes(),
        check=True,
    )


NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def note_number(v):
    if re.fullmatch(r"-?\d+", v):
        return int(v)
    m = re.fullmatch(r"([A-Ga-g])([#b]?)(-?\d)", v)
    n = NOTE[m.group(1).upper()] + (1 if m.group(2) == "#" else -1 if m.group(2) == "b" else 0)
    return n + 12 * (int(m.group(3)) + 1)


def build(spec, cache):
    archive = download(spec["url"], cache)
    base = extract(archive, cache)
    sfz_path = None
    for dirpath, _, files in os.walk(base):
        if spec["sfz"] in files:
            sfz_path = os.path.join(dirpath, spec["sfz"])
    assert sfz_path, spec["sfz"]
    folder = os.path.dirname(sfz_path)
    regions = [r for r in parse_sfz(open(sfz_path, encoding="utf-8", errors="replace").read()) if keep(r)]
    out_dir = os.path.join(OUT, spec["id"])
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        os.remove(os.path.join(out_dir, f))

    rate = spec["rate"]
    items = []
    for r in regions:
        lo = note_number(r.get("lokey", r.get("key", "0")))
        hi = note_number(r.get("hikey", r.get("key", "127")))
        if hi < spec["keys"][0] or lo > spec["keys"][1]:
            continue
        center = note_number(r.get("pitch_keycenter", r.get("key", "60")))
        tune = float(r.get("tune", 0)) + 100 * float(r.get("transpose", 0))
        src = os.path.join(folder, r.get("default_path", ""), r["sample"].replace("\\", "/"))
        x = decode(src, rate)
        if spec.get("retune"):
            # Measure the real pitch: fix an octave transposition (xylophones sound an octave up)
            # and tune each sample to equal temperament, so every set plays the same pitches.
            d = measured_pitch(x, rate) - center
            octave = 12 * round(d / 12)
            center += octave
            tune = round(-(d - octave) * 100, 1)
            lo += octave
            hi += octave
        item = {"lo": lo, "hi": hi, "root": center, "tune": tune, "data": x, "src": r["sample"]}
        if spec["loop"] and "loop_start" in r and "loop_end" in r:
            nat = native_rate(src)
            ls = int(r["loop_start"]) * rate / nat
            le = int(r["loop_end"]) * rate / nat
            item["data"] = x[: int(le) + 64]
            item["loop"] = (ls / rate, le / rate)
        else:
            n = int(spec["seconds"] * rate)
            y = x[:n].copy()
            f = int(spec["fade"] * rate)
            if len(y) > f > 0:
                y[-f:] *= np.linspace(1, 0, f) ** 2
            item["data"] = y
        items.append(item)

    # Keep every n-th zone to save space, then let each sample cover the keys up to halfway to its neighbours.
    items = sorted(items, key=lambda i: i["root"])[:: spec.get("every", 1)]
    for k, i in enumerate(items):
        i["lo"] = items[k - 1]["root"] + (i["root"] - items[k - 1]["root"]) // 2 + 1 if k > 0 else min(i["lo"], i["root"])
        i["hi"] = i["root"] + (items[k + 1]["root"] - i["root"]) // 2 if k + 1 < len(items) else max(i["hi"], i["root"])
    peak = max(float(np.max(np.abs(i["data"]))) for i in items)
    gain = 0.89 / peak  # about -1 dBFS for the loudest sample of the set
    samples = []
    for i in sorted(items, key=lambda i: i["root"]):
        name = re.sub(r"[^A-Za-z0-9#_-]", "_", os.path.splitext(os.path.basename(i["src"]))[0]) + ".flac"
        name = name.replace("#", "s")
        encode(i["data"] * gain, rate, os.path.join(out_dir, name))
        s = {"file": name, "root": i["root"], "low": i["lo"], "high": i["hi"]}
        if i["tune"]:
            s["tune"] = i["tune"]
        if "loop" in i:
            s["loopStart"] = round(i["loop"][0], 6)
            s["loopEnd"] = round(i["loop"][1], 6)
        samples.append(s)

    manifest = {
        "format": "datenrolle-instrument/1",
        "id": spec["id"],
        "name": spec["name"],
        "licence": "CC0-1.0",
        "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
        "author": spec["author"],
        "source": spec["page"],
        "download": spec["url"],
        "changes": "One sample per pitch zone, mixed to mono, resampled to %d Hz, trimmed%s, and normalised by Datenrolle's build script." % (rate, " and faded out" if not spec["loop"] else " after the loop end"),
        "release": spec["release"],
        "samples": samples,
    }
    with open(os.path.join(out_dir, "instrument.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    for dirpath, _, files in os.walk(folder):
        for fn in files:
            if fn.lower() in ("readme.txt", "cc0.txt"):
                with open(os.path.join(dirpath, fn), "rb") as a, open(os.path.join(out_dir, "ORIGINAL-" + fn.upper()), "wb") as b:
                    b.write(a.read())
        break
    size = sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir))
    print(spec["id"], len(samples), "samples", round(size / 1024), "KiB")
    return {"id": spec["id"], "name": spec["name"], "licence": "CC0-1.0", "path": "sounds/%s/" % spec["id"], "bytes": size}


def main():
    cache = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, ".sound-cache")
    os.makedirs(OUT, exist_ok=True)
    index = [build(s, cache) for s in SETS]
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"format": "datenrolle-sound-index/1", "sets": index}, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()

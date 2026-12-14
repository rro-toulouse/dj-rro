"""Génère les Charts d'un Mix maison à partir de ses trois Stems (engine.md §7.1).

    python tools/auto-chart.py <dossier-du-mix> [--bpm <bpm>] [--difficulty <d> ...] [--force]

Pensé pour un mix d'un seul morceau séparé par `tools/split-stems.ps1` : green = voix,
blue = autre, red = batterie + basse. Le Chart obtenu est un premier jet à jouer et à retoucher,
pas un chart fait à la main.

Ce que fait l'outil :
- Grille : tempo constant. Le BPM vient d'un ajustement linéaire des temps détectés dans red
  (ou de --bpm). La phase est celle qui maximise les attaques de red. La mesure commence là où
  la grosse caisse (red < 150 Hz) frappe le plus.
- Sections : une toutes les 8 mesures, nommées d'après la voix et l'énergie (Intro, Couplet,
  Refrain, Instru, Outro).
- Crossfader : la même partition à toutes les Difficultés, sauf qu'il revient au centre sur les
  Scratch Zones en plus de Hard et d'Expert.
  Centre au début et à la fin ; green quand la voix domine, blue sans voix ; coupes green / blue
  dans les Refrains ; retour au centre une mesure sur quatre et pendant les scratchs.
- Taps : sur la grille, la Lane dont l'attaque dépasse le plus son propre seuil, au plus un par
  temps. Jamais green ou blue dans une Scratch Zone (engine.md §7.2).
- Scratchs : des Scratch Zones d'une mesure sur la Lane la plus présente. Les scratchs y sont
  tenus « any » dans les Difficultés basses, courts et alternés up / down en Hard et en Expert.
- Euphoria au début d'un Refrain sur deux. Filter sur blue à la fin des Instrus, et à la fin
  des Refrains en Hard et en Expert. Centre forcé sur les sorties du centre dans les Difficultés
  basses.

Les densités sont en notes par temps.
Chaque Chart écrit doit encore être chargé par le moteur, par exemple avec
`rro-cli play <mix> --difficulty <d>`, qui refuse un Chart invalide en nommant la règle.

Prérequis : `python -m pip install librosa`. Le process complet (split-stems.ps1 puis cet outil)
et les densités par Difficulté : `docs/import/auto-chart.md`.
"""
import argparse
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

SR, HOP = 22050, 128
DIFFICULTIES = ["beginner", "easy", "medium", "hard", "expert"]

# taps : taps par temps ; offbeat : croches permises ; scratch_every : une Scratch Zone toutes
# les N mesures d'une Section ; scratch : motif des scratchs dans la Zone ; forced : part des
# sorties du centre couvertes par un centre forcé ; fx_refrain : Filter aussi en fin de Refrain.
PRESETS = {
    "beginner": dict(taps=0.18, offbeat=False, scratch_every=16, scratch="held1", forced=1.0, fx_refrain=False),
    "easy": dict(taps=0.20, offbeat=False, scratch_every=8, scratch="held2", forced=1.0, fx_refrain=False),
    "medium": dict(taps=0.24, offbeat=True, scratch_every=8, scratch="held2", forced=0.66, fx_refrain=False),
    "hard": dict(taps=0.42, offbeat=True, scratch_every=4, scratch="beats", forced=0.0, fx_refrain=True),
    "expert": dict(taps=0.48, offbeat=True, scratch_every=4, scratch="eighths", forced=0.0, fx_refrain=True),
}


def us(seconds):
    return int(round(seconds * 1e6))


class Analysis:
    """Les attaques et les niveaux des trois Stems, et la grille de mesures."""

    def __init__(self, mix: Path, bpm=None):
        import librosa

        self.librosa = librosa
        y = {s: librosa.load(str(mix / f"{s}.flac"), sr=SR, mono=True)[0] for s in ("green", "blue", "red")}
        self.duration = len(y["red"]) / SR
        self.on_r = self._onset(y["red"])
        self.on_low = self._onset(y["red"], fmax=150)
        self.on_g = self._onset(y["green"])
        self.on_b = self._onset(y["blue"])
        self.t = librosa.times_like(self.on_r, sr=SR, hop_length=HOP)
        n = len(self.t)
        self.rms = {s: librosa.feature.rms(y=y[s], frame_length=2048, hop_length=HOP)[0][:n] for s in y}
        self.bpm = bpm or self._bpm(y["red"])
        self.beat = 60.0 / self.bpm
        self._grid()

    def _onset(self, y, fmax=None):
        S = np.abs(self.librosa.stft(y, n_fft=1024, hop_length=HOP))
        if fmax:
            S = S[: int(fmax / (SR / 1024)) + 1]
        return self.librosa.onset.onset_strength(S=self.librosa.amplitude_to_db(S), sr=SR, hop_length=HOP)

    def _bpm(self, y):
        _, beats = self.librosa.beat.beat_track(y=y, sr=SR, units="time", tightness=400)
        k = np.arange(len(beats))
        period, _ = np.polyfit(k, beats, 1)
        return round(60.0 / period, 2)

    def _grid(self):
        beat, dur = self.beat, self.duration
        phases = np.arange(0, beat, 0.002)
        score = [np.interp(np.arange(p, dur, beat), self.t, self.on_r).sum() for p in phases]
        self.phase = float(phases[int(np.argmax(score))])
        beats = np.arange(self.phase, dur - beat, beat)
        low = np.interp(beats, self.t, self.on_low)
        self.downbeat = int(np.argmax([low[k::4].sum() for k in range(4)]))
        bars = beats[self.downbeat :: 4]
        self.bars = bars[bars + 4 * beat <= dur]

    def mean(self, v, t0, t1):
        i0, i1 = np.searchsorted(self.t, [t0, t1])
        return float(v[i0 : max(i1, i0 + 1)].mean())

    def peak(self, env, times):
        w = int(0.03 * SR / HOP)
        return np.array([env[max(0, i - w) : i + w + 1].max() for i in np.searchsorted(self.t, times)])


def structure(a: Analysis):
    """Activité normalisée par mesure, et Sections de 8 mesures."""
    bars, bar_len = a.bars, 4 * a.beat
    act = {}
    for s in ("green", "blue", "red"):
        v = np.array([a.mean(a.rms[s], t, t + bar_len) for t in bars])
        act[s] = v / (np.percentile(v, 95) + 1e-9)
    energy = (act["green"] + act["blue"] + act["red"]) / 3
    voice = act["green"] > 0.35
    hi = np.percentile(energy, 60)
    n = len(bars)
    sections = []
    for s in range(0, n, 8):
        blk = slice(s, min(s + 8, n))
        v, e = voice[blk].mean(), energy[blk].mean()
        if s == 0 and v < 0.5:
            name = "Intro"
        elif s + 8 >= n and v < 0.5:
            name = "Outro"
        elif v >= 0.5 and e >= hi:
            name = "Refrain"
        elif v >= 0.5:
            name = "Couplet"
        else:
            name = "Instru"
        sections.append((s, name))
    return act, voice, sections


def chart(a: Analysis, preset: dict):
    act, voice, sections = structure(a)
    bars, beat = a.bars, a.beat
    n = len(bars)
    section_of = {k: name for s, name in sections for k in range(s, min(s + 8, n))}

    # Markers.
    total = Counter(name for _, name in sections)
    seen = Counter()
    markers = [{"type": "tempo", "start_us": us(bars[0]), "beat_us": us(beat)}]
    for s, name in sections:
        seen[name] += 1
        label = f"{name} {seen[name]}" if total[name] > 1 else name
        markers.append({"type": "section", "start_us": us(bars[s]), "name": label})

    notes, zones = [], []

    # Scratch Zones : à partir de la mesure 6 d'une Section (3 dans un Refrain), puis toutes les
    # `scratch_every` mesures, jamais sur la première ni la dernière mesure.
    scratch_bars = {}
    for i, (s, name) in enumerate(sections):
        if name not in ("Couplet", "Instru", "Refrain"):
            continue
        if preset["scratch_every"] > 8 and i % 2 == 1:
            continue
        first = s + (3 if name == "Refrain" else 6)
        for k in range(first, min(s + 8, n - 1), max(preset["scratch_every"], 1)):
            if k < s + 8:
                scratch_bars[k] = "green" if act["green"][k] > act["blue"][k] else "blue"
        if preset["scratch_every"] < 8 and s + 1 < n - 1:
            k = s + 1
            scratch_bars.setdefault(k, "green" if act["green"][k] > act["blue"][k] else "blue")
    for k, lane in sorted(scratch_bars.items()):
        t0 = bars[k]
        zones.append({"type": "scratch", "lane": lane, "start_us": us(t0), "end_us": us(t0 + 4 * beat)})
        pattern = preset["scratch"]
        if pattern == "held1":
            spans = [(0, 4, "any")]
        elif pattern == "held2":
            spans = [(0, 2, "any"), (2, 4, "any")]
        elif pattern == "beats":
            spans = [(j, None, "up" if j % 2 == 0 else "down") for j in range(4)]
        else:  # croches
            spans = [(j / 2, None, "up" if j % 2 == 0 else "down") for j in range(8)]
        for start, end, direction in spans:
            note = {"type": "scratch", "lane": lane, "direction": direction, "start_us": us(t0 + start * beat)}
            if end is not None:
                note["end_us"] = us(t0 + end * beat)
            notes.append(note)

    # Crossfader : la même partition pour toutes les Difficultés, au centre sur les mesures de
    # scratch du Medium (mesure 6 d'une Section, 3 d'un Refrain) et sur celles de la Difficulté.
    xfade_scratch = {s + (3 if name == "Refrain" else 6) for s, name in sections if name in ("Couplet", "Instru", "Refrain")}
    crossfades = {us(bars[0]): "centre"}
    state = "centre"
    for k in range(1, n - 1):
        t = bars[k]
        if k in xfade_scratch or k in scratch_bars:
            if state != "centre":
                crossfades[us(t)] = "centre"
                state = "centre"
            continue
        if section_of[k] == "Refrain" and k % 2 == 1:
            crossfades[us(t)] = "green"
            crossfades[us(t + 2 * beat)] = "blue"
            state = "blue"
            continue
        if voice[k] and act["green"][k] > 1.15 * act["blue"][k]:
            want = "green"
        elif not voice[k] and act["blue"][k] > 0.3:
            want = "blue"
        else:
            want = "centre"
        if k % 4 == 0:
            want = "centre"
        if want != state:
            crossfades[us(t)] = want
            state = want
    crossfades[us(bars[n - 1])] = "centre"
    ordered = sorted(crossfades.items())
    for t_us, target in ordered:
        notes.append({"type": "crossfade", "target": target, "start_us": t_us})

    # Centre forcé sur une part des sorties du centre (une sur trois gardée au Medium).
    excursions = [(t, ordered[i + 1][0]) for i, (t, target) in enumerate(ordered[:-1]) if target != "centre"]
    for i, (t0, t1) in enumerate(excursions):
        if preset["forced"] >= 1.0 or (preset["forced"] > 0 and i % 3 != 2):
            zones.append({"type": "forced-centre", "lane": "red", "start_us": t0, "end_us": t1})

    # Taps.
    step = beat / 2 if preset["offbeat"] else beat
    grid = np.arange(bars[0], bars[-1] + 4 * beat - 1e-6, step)
    cand = {"green": a.peak(a.on_g, grid), "blue": a.peak(a.on_b, grid), "red": a.peak(a.on_low, grid)}
    for lane in cand:
        cand[lane] = cand[lane] / (np.percentile(cand[lane], 90) + 1e-9)
    picks = []
    for i, t in enumerate(grid):
        k = int((t - bars[0] + 1e-6) // (4 * beat))
        if k == 0 or k >= n - 1:
            continue
        lane = max(cand, key=lambda l: cand[l][i])
        if lane == "green" and not voice[k]:
            continue
        if k in scratch_bars and lane != "red":
            continue
        picks.append((cand[lane][i], t, lane))
    picks.sort(reverse=True)
    wanted = int(preset["taps"] * (n - 2) * 4)
    taken = set()
    scratch_starts = {x["start_us"] for x in notes if x["type"] == "scratch"}
    for score, t, lane in picks:
        if len(taken) >= wanted or score < 0.8:
            break
        slot = int(np.floor((t - bars[0]) / beat + 1e-6))
        if slot in taken or us(t) in scratch_starts and lane != "red":
            continue
        taken.add(slot)
        notes.append({"type": "tap", "lane": lane, "start_us": us(t)})

    # Euphoria et Filter.
    refrains = [s for s, name in sections if name == "Refrain"]
    for s in refrains[::2]:
        if s + 4 < n:
            zones.append({"type": "euphoria", "lane": "red", "start_us": us(bars[s]), "end_us": us(bars[s + 4])})
    for s, name in sections:
        e = min(s + 8, n - 1)
        if (name == "Instru" or (preset["fx_refrain"] and name == "Refrain")) and e - 2 > s:
            zones.append({"type": "fx", "lane": "blue", "effect": "filter", "start_us": us(bars[e - 2]), "end_us": us(bars[e])})

    notes.sort(key=lambda x: (x["start_us"], x["type"]))
    zones.sort(key=lambda x: (x["start_us"], x["type"]))
    return {"format": 1, "markers": markers, "notes": notes, "zones": zones}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="Génère les Charts d'un Mix maison à partir de ses Stems.")
    p.add_argument("mix", type=Path, help="dossier du Mix (green.flac, blue.flac, red.flac)")
    p.add_argument("--bpm", type=float, help="tempo du morceau ; détecté sinon")
    p.add_argument("--difficulty", action="append", choices=DIFFICULTIES, help="Difficulté à générer (répétable) ; toutes sinon")
    p.add_argument("--force", action="store_true", help="remplace un chart_<d>.json existant")
    args = p.parse_args()

    missing = [s for s in ("green", "blue", "red") if not (args.mix / f"{s}.flac").is_file()]
    if missing:
        sys.exit(f"{args.mix} : Stems absents ({', '.join(missing)}.flac)")
    difficulties = args.difficulty or DIFFICULTIES
    existing = [d for d in difficulties if (args.mix / f"chart_{d}.json").exists()]
    if existing and not args.force:
        sys.exit(f"{args.mix} a déjà chart_{existing[0]}.json : passez --force pour le remplacer")

    a = Analysis(args.mix, args.bpm)
    print(f"grille : {a.bpm} BPM, premier temps à {a.phase:.3f} s, {len(a.bars)} mesures")
    print("sections :", " | ".join(name for _, name in structure(a)[2]))
    for d in difficulties:
        c = chart(a, PRESETS[d])
        (args.mix / f"chart_{d}.json").write_text(json.dumps(c, indent=2, ensure_ascii=False), encoding="utf-8")
        kinds = Counter(x["type"] for x in c["notes"])
        zk = Counter(x["type"] for x in c["zones"])
        print(f"  chart_{d}.json : " + ", ".join(f"{v} {k}" for k, v in sorted(kinds.items()))
              + " ; zones " + ", ".join(f"{v} {k}" for k, v in sorted(zk.items())))


if __name__ == "__main__":
    main()

import { useState, useEffect, useRef, useMemo, useCallback } from "react";

// ---- Drum notation engraver -------------------------------------------
// Pure functions: song data in, list of primitive shapes out.
// Staff units: y is in staff spaces measured from the top line (0 = top line,
// 4 = bottom line, x.5 = a space). Standard PAS drum-set key.

const SP = 9; // px per staff space

const INSTR = {
  crash:  { name: "Crash",     short: "CR", y: -1,   head: "x", voice: "hands" },
  hihat:  { name: "Hi-hat",    short: "HH", y: -0.5, head: "x", voice: "hands" },
  ride:   { name: "Ride",      short: "RD", y: 0,    head: "x", voice: "hands" },
  tom1:   { name: "High tom",  short: "T1", y: 0.5,  head: "o", voice: "hands" },
  tom2:   { name: "Mid tom",   short: "T2", y: 1,    head: "o", voice: "hands" },
  snare:  { name: "Snare",     short: "SN", y: 1.5,  head: "o", voice: "hands" },
  floor:  { name: "Floor tom", short: "FT", y: 2.5,  head: "o", voice: "hands" },
  kick:   { name: "Kick",      short: "BD", y: 3.5,  head: "o", voice: "feet"  },
  hhfoot: { name: "HH foot",   short: "HF", y: 4.5,  head: "x", voice: "feet"  },
};
const ORDER = Object.keys(INSTR);
const EMPTY = "----------------";

function normalizeBar(bar) {
  const o = {};
  ORDER.forEach((i) => { o[i] = (bar[i] || EMPTY).padEnd(16, "-").slice(0, 16); });
  return o;
}

// Turn a 16-slot grid into rhythmic events for one voice, one beat at a time.
// dur is in 16ths: 1 = sixteenth, 2 = eighth, 3 = dotted eighth, 4 = quarter.
function voiceEvents(bar, voice) {
  const insts = voice === "all" ? ORDER : ORDER.filter((i) => INSTR[i].voice === voice);
  const onsets = Array.from({ length: 16 }, () => []);
  insts.forEach((i) => {
    const row = bar[i];
    for (let s = 0; s < 16; s++) if (row[s] !== "-") onsets[s].push({ inst: i, art: row[s] });
  });
  const anyHit = onsets.some((o) => o.length);
  const beats = [];
  for (let b = 0; b < 4; b++) {
    const start = b * 4;
    const items = [];
    const on = [0, 1, 2, 3].filter((k) => onsets[start + k].length);
    if (!on.length) {
      items.push({ slot: start, dur: 4, rest: true });
    } else {
      if (on[0] > 0) items.push(...rests(start, on[0]));
      on.forEach((k, idx) => {
        const next = idx + 1 < on.length ? on[idx + 1] : 4;
        items.push({ slot: start + k, dur: next - k, rest: false, notes: onsets[start + k] });
      });
    }
    beats.push(items);
  }
  return { beats, anyHit };
}

function rests(slot, len) {
  if (len === 1) return [{ slot, dur: 1, rest: true }];
  if (len === 2) return [{ slot, dur: 2, rest: true }];
  return [{ slot, dur: 2, rest: true }, { slot: slot + 2, dur: 1, rest: true }];
}

// ---- shape helpers ----------------------------------------------------
const STEM = 3.3 * SP;
const line = (S, x1, y1, x2, y2, w = 1) => S.push({ t: "line", x1, y1, x2, y2, w });
const rect = (S, x, y, w, h) => S.push({ t: "rect", x, y, w, h });
const text = (S, x, y, s, size, o = {}) => S.push({ t: "text", x, y, s, size, ...o });

function head(S, inst, x, y, art) {
  const def = INSTR[inst];
  if (def.y <= -1) line(S, x - 8, y, x + 8, y, 1); // ledger line for crash
  if (def.head === "x") {
    line(S, x - 3.8, y - 3.8, x + 3.8, y + 3.8, 1.7);
    line(S, x - 3.8, y + 3.8, x + 3.8, y - 3.8, 1.7);
  } else {
    S.push({ t: "ellipse", cx: x, cy: y, rx: 5.2, ry: 3.7, rot: -20 });
  }
  if (art === "g") {
    text(S, x - 8.5, y + 4, "(", 12, { anchor: "middle" });
    text(S, x + 8.5, y + 4, ")", 12, { anchor: "middle" });
  }
}

function flag(S, x, y, dir, n) {
  const s = dir === "up" ? 1 : -1;
  for (let k = 0; k < n; k++) {
    const yy = y + s * k * 7;
    S.push({ t: "path", fill: true,
      d: `M${x},${yy} C${x + 1},${yy + s * 9} ${x + 9},${yy + s * 10} ${x + 8},${yy + s * 22} C${x + 8},${yy + s * 14} ${x + 3},${yy + s * 11} ${x},${yy + s * 9} Z` });
  }
}

function restGlyph(S, dur, cx, cy) {
  if (dur === 4) {
    S.push({ t: "path", fill: false, w: 3.6, d: `M${cx - 3},${cy - 13} L${cx + 3.5},${cy - 5.5} L${cx - 2},${cy + 1} L${cx + 3.5},${cy + 7.5}` });
    S.push({ t: "path", fill: true, w: 1.4, d: `M${cx + 3.5},${cy + 7.5} C${cx + 1},${cy + 6} ${cx - 2.5},${cy + 7} ${cx - 1},${cy + 11.5} C${cx - 6},${cy + 9} ${cx - 5},${cy + 3.5} ${cx + 1.5},${cy + 5.5} Z` });
  } else if (dur === 2) {
    S.push({ t: "circle", cx: cx - 3, cy: cy - 4, r: 2.2 });
    S.push({ t: "path", fill: false, w: 1.3, d: `M${cx - 3},${cy - 4} C${cx - 1},${cy} ${cx + 2},${cy} ${cx + 4},${cy - 5}` });
    line(S, cx + 4, cy - 5, cx - 1, cy + 8, 1.4);
  } else {
    S.push({ t: "circle", cx: cx - 3, cy: cy - 6, r: 2.1 });
    S.push({ t: "circle", cx: cx - 4.5, cy: cy + 1, r: 2.1 });
    S.push({ t: "path", fill: false, w: 1.3, d: `M${cx - 3},${cy - 6} C${cx - 1},${cy - 2} ${cx + 2},${cy - 2} ${cx + 4.5},${cy - 7}` });
    S.push({ t: "path", fill: false, w: 1.3, d: `M${cx - 4.5},${cy + 1} C${cx - 2.5},${cy + 5} ${cx + 0.5},${cy + 5} ${cx + 2.5},${cy}` });
    line(S, cx + 4.5, cy - 7, cx - 2.5, cy + 12, 1.4);
  }
}

function engraveVoice(S, ev, dir, top, slotX) {
  const sign = dir === "up" ? -1 : 1;
  const restY = dir === "up" ? top + 1 * SP : top + 3.5 * SP;
  const groups = [];
  const eighths = (b) => b.every((it) => !it.rest && it.dur === 2);
  for (let i = 0; i < ev.beats.length; i += 2) {
    const a = ev.beats[i], b = ev.beats[i + 1];
    if (b && eighths(a) && eighths(b)) groups.push(a.concat(b));
    else { groups.push(a); if (b) groups.push(b); }
  }
  groups.forEach((items) => {
    items.filter((it) => it.rest).forEach((it) => restGlyph(S, it.dur, slotX[it.slot], restY));
    const notes = items.filter((it) => !it.rest);
    const geo = notes.map((n) => {
      const ys = n.notes.map((nn) => top + INSTR[nn.inst].y * SP);
      const x = slotX[n.slot];
      const stemX = x + (dir === "up" ? 4.6 : -4.6);
      const extreme = dir === "up" ? Math.min(...ys) : Math.max(...ys);
      const base = dir === "up" ? Math.max(...ys) : Math.min(...ys);
      return { n, x, ys, stemX, extreme, base, end: extreme + sign * STEM };
    });
    const beamable = geo.filter((g) => g.n.dur < 4);
    let end = null;
    if (beamable.length >= 2) {
      end = dir === "up" ? Math.min(...beamable.map((g) => g.end)) : Math.max(...beamable.map((g) => g.end));
    }
    geo.forEach((g) => {
      g.n.notes.forEach((nn, i) => head(S, nn.inst, g.x, g.ys[i], nn.art));
      const stemEnd = end ?? g.end;
      line(S, g.stemX, g.base, g.stemX, stemEnd, 1.3);
      if (g.n.dur === 3) {
        g.n.notes.forEach((nn, i) => {
          const onLine = Number.isInteger(INSTR[nn.inst].y);
          S.push({ t: "circle", cx: g.x + 9.5, cy: g.ys[i] - (onLine ? SP / 2 : 0), r: 1.8 });
        });
      }
      if (beamable.length === 1 && g.n.dur < 4) flag(S, g.stemX, stemEnd, dir, g.n.dur === 1 ? 2 : 1);
      if (g.n.notes.some((nn) => nn.art === "X")) {
        text(S, g.x, dir === "up" ? stemEnd - 5 : stemEnd + 13, ">", 13, { anchor: "middle", weight: 700 });
      }
    });
    if (end !== null) {
      const beam = (x1, x2, y) => {
        const yTop = dir === "up" ? y : y - 4;
        rect(S, Math.min(x1, x2) - 0.65, yTop, Math.abs(x2 - x1) + 1.3, 4);
      };
      beam(beamable[0].stemX, beamable[beamable.length - 1].stemX, end);
      const y2 = end - sign * 7;
      beamable.forEach((g, i) => {
        if (g.n.dur !== 1) return;
        const next = beamable[i + 1], prev = beamable[i - 1];
        if (next && next.n.dur === 1) beam(g.stemX, next.stemX, y2);
        else if (!(prev && prev.n.dur === 1)) beam(g.stemX, g.stemX + (prev ? -8 : 8), y2);
      });
    }
  });
}

// Lay out a whole song. Returns shapes plus per-bar hit boxes for
// playhead/selection. width is the available pixel width.
function engrave(song, width, opts = {}) {
  const bars = song.bars.map(normalizeBar);
  const S = [];
  const boxes = [];
  const leftPad = 8, rightPad = 8;
  const bps = Math.max(1, Math.floor((width - 60) / 230));
  const nSys = Math.ceil(bars.length / bps);
  const ABOVE = 50, BELOW = 48, SYS_H = ABOVE + 4 * SP + BELOW;
  for (let s = 0; s < nSys; s++) {
    const sysTop = 10 + s * SYS_H;
    const top = sysTop + ABOVE;
    const clefW = s === 0 ? 48 : 26;
    const x0 = leftPad + clefW;
    const sysBars = bars.slice(s * bps, s * bps + bps);
    const barW = (width - x0 - rightPad) / bps;
    const staffRight = x0 + barW * sysBars.length;
    for (let i = 0; i < 5; i++) line(S, leftPad, top + i * SP, staffRight, top + i * SP, 1);
    rect(S, leftPad + 6, top + SP, 3, 2 * SP);
    rect(S, leftPad + 12, top + SP, 3, 2 * SP);
    if (s === 0) {
      text(S, leftPad + 34, top + 2 * SP - 1.5, "4", 21, { anchor: "middle", serif: true, weight: 700 });
      text(S, leftPad + 34, top + 4 * SP - 1.5, "4", 21, { anchor: "middle", serif: true, weight: 700 });
    }
    sysBars.forEach((bar, c) => {
      const bi = s * bps + c;
      const bx = x0 + c * barW;
      const slotW = (barW - 18) / 16;
      const slotX = Array.from({ length: 16 }, (_, k) => bx + 10 + slotW * (k + 0.5));
      boxes.push({ index: bi, x: bx, y: sysTop, w: barW, h: SYS_H, staffTop: top, slotX, slotW });
      if (opts.counts) {
        ["1", "+", "2", "+", "3", "+", "4", "+"].forEach((c, k) => text(S, slotX[k * 2], sysTop + 12, c, 10, { anchor: "middle" }));
      } else text(S, bx + 3, sysTop + 14, String(bi + 1), 10, { serif: true, italic: true });
      const last = bi === bars.length - 1;
      if (last) {
        line(S, bx + barW - 5, top, bx + barW - 5, top + 4 * SP, 1);
        rect(S, bx + barW - 2.5, top, 3, 4 * SP);
      } else {
        line(S, bx + barW, top, bx + barW, top + 4 * SP, 1);
      }
      if (opts.singleVoice) {
        const all = voiceEvents(bar, "all");
        if (all.anyHit) engraveVoice(S, all, "up", top, slotX);
        else rect(S, bx + barW / 2 - 6, top + SP, 12, 4.5);
        return;
      }
      const hands = voiceEvents(bar, "hands");
      const feet = voiceEvents(bar, "feet");
      if (!hands.anyHit && !feet.anyHit) {
        rect(S, bx + barW / 2 - 6, top + SP, 12, 4.5);
        return;
      }
      if (hands.anyHit) engraveVoice(S, hands, "up", top, slotX);
      if (feet.anyHit) engraveVoice(S, feet, "down", top, slotX);
    });
  }
  return { shapes: S, boxes, height: 10 + nSys * SYS_H + 6, systemH: SYS_H };
}


// ---- Legend (drum key) --------------------------------------------------
function miniStaff(S, top, width) {
  for (let i = 0; i < 5; i++) line(S, 4, top + i * SP, width - 4, top + i * SP, 1);
  rect(S, 10, top + SP, 3, 2 * SP);
  rect(S, 16, top + SP, 3, 2 * SP);
}

function legend(width, insts = ORDER, examples = false) {
  const S = [];
  const rowW = Math.max(width, insts.length * 64);
  let y = 4;
  // instrument names stacked above the staff
  const lines = insts.map((i) => INSTR[i].name.split(" "));
  const maxLines = Math.max(...lines.map((l) => l.length));
  let top = y + maxLines * 13 + 22;
  miniStaff(S, top, rowW);
  const gap = (rowW - 40) / insts.length;
  insts.forEach((inst, i) => {
    const x = 36 + gap * (i + 0.5);
    lines[i].forEach((w, k) => text(S, x, y + 10 + k * 13, w, 11, { anchor: "middle" }));
    head(S, inst, x, top + INSTR[inst].y * SP);
  });
  y = top + 4 * SP + 18;
  if (!examples) return { shapes: S, height: y, width: rowW };
  const example = (rows, labels, extra = 0) => {
    top = y + 40 + extra;
    miniStaff(S, top, width);
    const bar = normalizeBar(rows);
    const slotW = (width - 56) / 16;
    const slotX = Array.from({ length: 16 }, (_, k) => 36 + slotW * (k + 0.5));
    const hands = voiceEvents(bar, "hands");
    const feet = voiceEvents(bar, "feet");
    if (hands.anyHit) engraveVoice(S, hands, "up", top, slotX);
    if (feet.anyHit) engraveVoice(S, feet, "down", top, slotX);
    const ly = top + 4 * SP + (feet.anyHit ? 46 : 18);
    labels.forEach(([slot, l]) => text(S, slotX[slot], ly, l, 9, { anchor: "middle" }));
    y = ly + 10;
  };
  example({ snare: "x---x-x-xxxxx--x" }, [[1, "1 beat"], [5, "halves"], [9, "quarters"], [13, "dotted + 16th"]]);
  example({ snare: "-----x----x----x" }, [[1, "beat rest"], [5, "16th rest"], [9, "8th rest"], [13, "8th + 16th"]]);
  example({ hihat: "x-x-x-x-x-x-x-x-", snare: "X-------g-------", kick: "x-------x-------" }, [[1, "accent"], [5, "hands up"], [9, "ghost"], [13, "feet down"]], 14);
  return { shapes: S, height: y + 2, width: rowW };
}


// ---- Songs (original exercises) ---------------------------------------
const SONGS = [
  { title: "Money beat", tempo: 92, bars: [
    { hihat: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", kick: "x-------x-------" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", kick: "x-----x-x-------" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", kick: "x-------x-x-----" },
    { crash: "", hihat: "x-x-x-x-x-x-", snare: "----x-------xxxx", kick: "x-----x-x-------" },
  ]},
  { title: "Sixteenth hi-hat groove", tempo: 78, bars: [
    { hihat: "xxxxxxxxxxxxxxxx", snare: "----x-------x---", kick: "x--x--x---x-x---" },
    { hihat: "xxxxxxxxxxxxxxxx", snare: "----x-------x---", kick: "x--x--x---x-x-x-" },
    { hihat: "xxxxxxxxxxxxxxxx", snare: "----x-------x---", kick: "x--x--x---x-x---" },
    { hihat: "xxxxxxxxxxxx", snare: "----x-------x-xx", tom1: "------------x---", floor: "-------------x--", kick: "x--x--x---x-----" },
  ]},
  { title: "Ghost note groove", tempo: 84, bars: [
    { hihat: "x-x-x-x-x-x-x-x-", snare: "---gX--g---gX-g-", kick: "x-------x-x-----" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "---gX--g---gX-g-", kick: "x-----x-x-------" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "---gX--g---gX-g-", kick: "x-------x-x-----" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "---gX--g---gX-gg", kick: "x-----x-x-----x-" },
  ]},
  { title: "Ride with foot hat", tempo: 104, bars: [
    { crash: "x---------------", ride: "--x-x-x-x-x-x-x-", snare: "----x-------x---", hhfoot: "----x-------x---", kick: "x-------x-------" },
    { ride: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", hhfoot: "----x-------x---", kick: "x-----x-x-------" },
    { ride: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", hhfoot: "----x-------x---", kick: "x-------x-------" },
    { ride: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", hhfoot: "----x-------x---", kick: "x-----x-x---x-x-" },
  ]},
  { title: "Fill primer", tempo: 96, bars: [
    { hihat: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", kick: "x-------x-------" },
    { snare: "xxxx", tom1: "----xxxx", tom2: "--------xxxx", floor: "------------xxxx", kick: "x---x---x---x---" },
    { hihat: "x-x-x-x-x-x-x-x-", snare: "----x-------x---", kick: "x-------x-------" },
    { snare: "xxxxxx--", tom1: "------xx", tom2: "--------xxx-", floor: "-----------xxxxx", kick: "x---x---x---x---" },
  ]},
  { title: "Blank sheet", tempo: 90, bars: [{}, {}, {}, {}] },
];

const cloneSong = (s) => ({ title: s.title, tempo: s.tempo, bars: s.bars.map(normalizeBar) });

// ---- Audio ------------------------------------------------------------
class DrumAudio {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  env(node, t, gain, dur) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.002), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    node.connect(g);
    g.connect(this.master);
    return g;
  }
  burst(t, dur, type, freq, q, gain) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    src.connect(f);
    this.env(f, t, gain, dur);
    src.start(t); src.stop(t + dur + 0.05);
  }
  tone(t, f0, f1, dur, gain, type = "sine") {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + Math.min(dur, 0.12));
    this.env(o, t, gain, dur);
    o.start(t); o.stop(t + dur + 0.05);
  }
  hit(inst, t, art) {
    const v = art === "g" ? 0.28 : art === "X" ? 1.25 : 0.85;
    switch (inst) {
      case "kick": this.tone(t, 150, 42, 0.38, v * 1.1); this.burst(t, 0.02, "lowpass", 900, 1, v * 0.5); break;
      case "snare": this.burst(t, 0.2, "bandpass", 1700, 0.7, v * 0.9); this.tone(t, 230, 170, 0.12, v * 0.45, "triangle"); break;
      case "hihat": this.burst(t, 0.06, "highpass", 8500, 1, v * 0.5); break;
      case "hhfoot": this.burst(t, 0.04, "highpass", 8000, 1, v * 0.3); break;
      case "ride": this.burst(t, 0.7, "bandpass", 5600, 2.5, v * 0.3); this.tone(t, 1250, 1250, 0.5, v * 0.12); break;
      case "crash": this.burst(t, 1.3, "highpass", 3800, 0.5, v * 0.55); break;
      case "tom1": this.tone(t, 280, 190, 0.3, v * 0.9); break;
      case "tom2": this.tone(t, 210, 145, 0.35, v * 0.9); break;
      case "floor": this.tone(t, 135, 85, 0.45, v); break;
      default: break;
    }
  }
  click(t, accent) {
    this.tone(t, accent ? 1700 : 1150, accent ? 1700 : 1150, 0.035, 0.45, "square");
  }
}

// ---- UI ---------------------------------------------------------------
const NAVY = "#1F2B3A", PAPER = "#FAF9F5", INK = "#1A1A1A", AMBER = "#F5A524", MUTED = "#9AA7B6";

function ShapeEl({ s }) {
  switch (s.t) {
    case "line": return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={INK} strokeWidth={s.w} strokeLinecap="round" />;
    case "rect": return <rect x={s.x} y={s.y} width={s.w} height={s.h} fill={INK} />;
    case "ellipse": return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} transform={`rotate(${s.rot} ${s.cx} ${s.cy})`} fill={INK} />;
    case "circle": return <circle cx={s.cx} cy={s.cy} r={s.r} fill={INK} />;
    case "path": return s.fill
      ? <path d={s.d} fill={INK} stroke={s.w ? INK : "none"} strokeWidth={s.w || 0} strokeLinejoin="round" />
      : <path d={s.d} fill="none" stroke={INK} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" />;
    case "text": return (
      <text x={s.x} y={s.y} fontSize={s.size} fontWeight={s.weight || 400} textAnchor={s.anchor || "start"}
        fontStyle={s.italic ? "italic" : "normal"} fill={INK}
        fontFamily={s.serif ? "Georgia, 'Times New Roman', serif" : "Helvetica, Arial, sans-serif"}>{s.s}</text>
    );
    default: return null;
  }
}

function Btn({ on, children, onClick, wide, primary }) {
  return (
    <button onClick={onClick}
      className={`rounded-md px-3 text-sm font-medium h-10 select-none ${wide ? "flex-1" : ""}`}
      style={{
        background: primary ? AMBER : on ? "rgba(245,165,36,0.18)" : "rgba(255,255,255,0.06)",
        color: primary ? NAVY : on ? AMBER : "#E6EAF0",
        border: `1px solid ${primary ? AMBER : on ? AMBER : "rgba(255,255,255,0.14)"}`,
        fontFamily: "system-ui, sans-serif",
      }}>{children}</button>
  );
}

export default function DrumPractice() {
  const [songIdx, setSongIdx] = useState(0);
  const [song, setSong] = useState(() => cloneSong(SONGS[0]));
  const [tempo, setTempo] = useState(SONGS[0].tempo);
  const [playing, setPlaying] = useState(false);
  const [metro, setMetro] = useState(true);
  const [countIn, setCountIn] = useState(true);
  const [loop, setLoop] = useState({ a: 0, b: 3 });
  const [cur, setCur] = useState(-1);
  const [counting, setCounting] = useState(0);
  const [editBar, setEditBar] = useState(0);
  const [width, setWidth] = useState(360);
  const [showKey, setShowKey] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [keyW, setKeyW] = useState(300);
  const [keyMore, setKeyMore] = useState(false);
  const [wide, setWide] = useState(false);

  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const keyRef = useRef(null);
  const cursorRef = useRef(null);
  const audioRef = useRef(null);
  const dragRef = useRef(null);
  const engRef = useRef(null);
  const live = useRef({ song, tempo, metro, loop });
  const sched = useRef({ slot: 0, next: 0, count: 0, timer: null, queue: [], raf: null });
  live.current = { song, tempo, metro, loop };

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(300, Math.floor(e[0].contentRect.width))));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    if (!showKey || !keyRef.current) return;
    const ro = new ResizeObserver((e) => setKeyW(Math.max(240, Math.floor(e[0].contentRect.width))));
    ro.observe(keyRef.current);
    return () => ro.disconnect();
  }, [showKey]);
  useEffect(() => {
    if (!showKey) return;
    const onKey = (e) => { if (e.key === "Escape") setShowKey(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showKey]);

  const eng = useMemo(() => engrave(song, width), [song, width]);
  engRef.current = eng;
  const usedInsts = useMemo(() => {
    const u = ORDER.filter((i) => song.bars.some((b) => /[^-]/.test(b[i])));
    return u.length ? u : ORDER;
  }, [song]);
  const key = useMemo(() => legend(keyW, usedInsts, keyMore), [keyW, usedInsts, keyMore]);
  const reduceMotion = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const hideCursor = () => { if (cursorRef.current) cursorRef.current.style.visibility = "hidden"; };

  const stop = useCallback(() => {
    const s = sched.current;
    if (s.timer) clearInterval(s.timer);
    if (s.raf) cancelAnimationFrame(s.raf);
    s.timer = null; s.raf = null; s.queue = [];
    hideCursor();
    setPlaying(false); setCur(-1); setCounting(0);
  }, []);

  const start = useCallback(() => {
    if (!audioRef.current) audioRef.current = new DrumAudio();
    const audio = audioRef.current;
    if (audio.ctx.state === "suspended") audio.ctx.resume();
    const s = sched.current;
    s.slot = live.current.loop.a * 16;
    s.next = audio.ctx.currentTime + 0.06;
    s.count = countIn ? 4 : 0;
    s.queue = [];
    setPlaying(true);
    const tick = () => {
      const { song, tempo, metro, loop } = live.current;
      const slotDur = 60 / tempo / 4;
      while (s.next < audio.ctx.currentTime + 0.15) {
        if (s.count > 0) {
          audio.click(s.next, s.count === 4);
          s.queue.push({ slot: -1, count: s.count, time: s.next, dur: slotDur * 4 });
          s.count--; s.next += slotDur * 4;
          continue;
        }
        const bar = Math.floor(s.slot / 16), k = s.slot % 16;
        if (metro && k % 4 === 0) audio.click(s.next, k === 0);
        const b = song.bars[bar];
        if (b) ORDER.forEach((i) => { const c = b[i][k]; if (c !== "-") audio.hit(i, s.next, c); });
        s.queue.push({ slot: s.slot, count: 0, time: s.next, dur: slotDur });
        s.slot++;
        if (s.slot >= (Math.min(loop.b, song.bars.length - 1) + 1) * 16) s.slot = loop.a * 16;
        s.next += slotDur;
      }
    };
    tick();
    s.timer = setInterval(tick, 25);
    let lastSlot = -2, lastCount = -1;
    const frame = () => {
      const now = audio.ctx.currentTime;
      while (s.queue.length > 1 && s.queue[1].time <= now) s.queue.shift();
      const ev = s.queue[0];
      if (ev && ev.time <= now) {
        if (ev.slot !== lastSlot) { lastSlot = ev.slot; setCur(ev.slot); }
        if (ev.count !== lastCount) { lastCount = ev.count; setCounting(ev.count); }
        const c = cursorRef.current;
        const box = ev.slot >= 0 ? engRef.current.boxes[Math.floor(ev.slot / 16)] : null;
        if (c && box) {
          const frac = Math.min(1, (now - ev.time) / ev.dur);
          const x = box.slotX[0] - box.slotW / 2 + ((ev.slot % 16) + frac) * box.slotW;
          c.setAttribute("x", x);
          c.setAttribute("y", box.staffTop - 44);
          c.setAttribute("width", box.slotW);
          c.style.visibility = "visible";
        } else hideCursor();
      }
      s.raf = requestAnimationFrame(frame);
    };
    s.raf = requestAnimationFrame(frame);
  }, [countIn]);

  useEffect(() => () => stop(), [stop]);

  const lastSys = useRef(-1);
  useEffect(() => {
    if (cur < 0 || !svgRef.current) return;
    const box = eng.boxes[Math.floor(cur / 16)];
    if (!box) return;
    const sys = Math.round(box.y / eng.systemH);
    if (sys === lastSys.current) return;
    lastSys.current = sys;
    const top = svgRef.current.getBoundingClientRect().top + window.scrollY + box.y - 90;
    window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
  }, [cur, eng, reduceMotion]);

  const pickSong = (i) => {
    stop();
    setSongIdx(i);
    const s = cloneSong(SONGS[i]);
    setSong(s); setTempo(s.tempo);
    setLoop({ a: 0, b: s.bars.length - 1 });
    setEditBar(0);
  };

  const setCell = (inst, k) => {
    setSong((prev) => {
      const bars = prev.bars.map((b) => ({ ...b }));
      const row = bars[editBar][inst].split("");
      const cyc = { "-": "x", x: "X", X: "g", g: "-" };
      row[k] = cyc[row[k]] || "-";
      bars[editBar][inst] = row.join("");
      return { ...prev, bars };
    });
  };
  const barOp = (op) => {
    setSong((prev) => {
      const bars = prev.bars.slice();
      if (op === "dup") bars.splice(editBar + 1, 0, { ...bars[editBar] });
      if (op === "clear") bars[editBar] = normalizeBar({});
      if (op === "del" && bars.length > 1) bars.splice(editBar, 1);
      return { ...prev, bars };
    });
    if (op === "del") { setEditBar((e) => Math.max(0, Math.min(e, song.bars.length - 2))); stop(); }
    if (op === "dup") setEditBar((e) => e + 1);
  };
  useEffect(() => {
    setLoop((l) => ({ a: Math.min(l.a, song.bars.length - 1), b: Math.min(Math.max(l.b, l.a), song.bars.length - 1) }));
  }, [song.bars.length]);

  // ---- loop handle dragging ----
  const barAt = (clientX, clientY) => {
    const r = svgRef.current.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const boxes = engRef.current.boxes;
    let best = null, bestD = Infinity;
    boxes.forEach((b) => {
      const dy = y < b.y ? b.y - y : y > b.y + b.h ? y - b.y - b.h : 0;
      const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - b.x - b.w : 0;
      const d = dy * 40 + dx;
      if (d < bestD) { bestD = d; best = b.index; }
    });
    return best;
  };
  const onHandleDown = (which) => (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = which;
  };
  const onHandleMove = (e) => {
    if (!dragRef.current) return;
    const i = barAt(e.clientX, e.clientY);
    if (i == null) return;
    setLoop((l) => dragRef.current === "a" ? { a: Math.min(i, l.b), b: l.b } : { a: l.a, b: Math.max(i, l.a) });
  };
  const onHandleUp = () => { dragRef.current = null; };

  const curBar = cur >= 0 ? Math.floor(cur / 16) : -1;
  const loopActive = !(loop.a === 0 && loop.b === song.bars.length - 1);
  const bar = song.bars[editBar] || normalizeBar({});
  const boxA = eng.boxes[loop.a], boxB = eng.boxes[loop.b];
  const handleH = 4 * SP + 40;

  const renderHandle = (which, box, right) => box && (
    <g key={"h" + which} style={{ cursor: "ew-resize", touchAction: "none" }}
      onPointerDown={onHandleDown(which)} onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={onHandleUp}>
      <rect x={(right ? box.x + box.w : box.x) - 14} y={box.staffTop - 20} width={28} height={handleH} fill="transparent" />
      <rect x={(right ? box.x + box.w : box.x) - 3} y={box.staffTop - 20} width={6} height={handleH} rx={3} fill={AMBER} />
      <rect x={(right ? box.x + box.w : box.x) - 7} y={box.staffTop - 20 + handleH / 2 - 12} width={14} height={24} rx={5} fill={AMBER} />
      <line x1={(right ? box.x + box.w : box.x) - 2} y1={box.staffTop - 20 + handleH / 2 - 5} x2={(right ? box.x + box.w : box.x) - 2} y2={box.staffTop - 20 + handleH / 2 + 5} stroke={NAVY} strokeWidth={1.4} />
      <line x1={(right ? box.x + box.w : box.x) + 2} y1={box.staffTop - 20 + handleH / 2 - 5} x2={(right ? box.x + box.w : box.x) + 2} y2={box.staffTop - 20 + handleH / 2 + 5} stroke={NAVY} strokeWidth={1.4} />
    </g>
  );

  const dockBtn = (label, on, onClick) => (
    <button onClick={onClick} className="flex h-12 flex-1 flex-col items-center justify-center rounded-xl text-xs font-medium"
      style={{ background: on ? "rgba(245,165,36,0.18)" : "rgba(255,255,255,0.06)", color: on ? AMBER : "#E6EAF0" }}>{label}</button>
  );

  return (
    <div className="min-h-screen w-full" style={{ background: NAVY, color: "#E6EAF0", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <div className="mx-auto max-w-3xl px-3 pt-4" style={{ paddingBottom: 120 }}>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate" style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: "italic", fontSize: 30, lineHeight: 1.05 }}>{song.title}</div>
            <div className="mt-1 text-xs" style={{ color: MUTED }}>{song.bars.length} bars, 4/4, drag the handles to set a loop</div>
          </div>
          <select value={songIdx} onChange={(e) => pickSong(Number(e.target.value))}
            className="h-9 rounded-md px-2 text-sm"
            style={{ background: "rgba(255,255,255,0.06)", color: "#E6EAF0", border: "1px solid rgba(255,255,255,0.14)" }}>
            {SONGS.map((s, i) => <option key={i} value={i} style={{ color: INK }}>{s.title}</option>)}
          </select>
        </div>

        <div ref={wrapRef} className="mt-4 overflow-hidden rounded-lg" style={{ background: PAPER, boxShadow: "0 1px 0 rgba(0,0,0,0.4), 0 12px 30px rgba(0,0,0,0.35)" }}>
          <svg ref={svgRef} width={width} height={eng.height} viewBox={`0 0 ${width} ${eng.height}`} style={{ display: "block", overflow: "visible" }}>
            {eng.boxes.map((b) => (b.index >= loop.a && b.index <= loop.b) && (
              <rect key={"l" + b.index} x={b.x} y={b.staffTop - 20} width={b.w} height={handleH} fill={AMBER} opacity={loopActive ? 0.16 : 0.07} />
            ))}
            {eng.boxes.map((b) => (
              <rect key={"e" + b.index} x={b.x + 1} y={b.y + 4} width={b.w - 2} height={b.h - 8} rx={6}
                fill={NAVY} fillOpacity={b.index === editBar ? 0.06 : 0}
                stroke={b.index === editBar ? NAVY : "none"} strokeOpacity={0.35} strokeDasharray="3 4"
                style={{ cursor: "pointer" }} onClick={() => setEditBar(b.index)} />
            ))}
            <rect ref={cursorRef} x={0} y={0} width={16} height={4 * SP + 86} rx={7} fill={AMBER} opacity={0.32}
              stroke={AMBER} strokeWidth={1.5} style={{ visibility: "hidden", pointerEvents: "none" }} />
            {eng.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
            {renderHandle("a", boxA, false)}
            {renderHandle("b", boxB, true)}
          </svg>
        </div>
      </div>

      {/* slide-up dock */}
      <div className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-3xl rounded-t-2xl"
        style={{ background: "#16202C", boxShadow: "0 -8px 30px rgba(0,0,0,0.45)", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <button onClick={() => setDockOpen((o) => !o)} aria-label={dockOpen ? "Collapse tools" : "Expand tools"} className="flex h-6 w-full items-center justify-center">
          <span style={{ width: 36, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.3)", display: "block" }} />
        </button>
        <div className="flex items-center gap-2 px-3 pb-3">
          <button onClick={() => (playing ? stop() : start())} className="h-12 w-20 rounded-xl text-base font-semibold" style={{ background: AMBER, color: NAVY }}>{playing ? "Stop" : "Play"}</button>
          <button onClick={() => setDockOpen(true)} className="h-12 w-20 rounded-xl" style={{ background: "rgba(255,255,255,0.06)", fontFamily: "Georgia, serif", fontSize: 18 }}>
            {counting ? <span style={{ color: AMBER, fontWeight: 700 }}>{counting}</span> : <><span style={{ fontSize: 13 }}>&#9833;</span> {tempo}</>}
          </button>
          {dockBtn("Click", metro, () => setMetro((m) => !m))}
          {dockBtn("Count-in", countIn, () => setCountIn((c) => !c))}
          {dockBtn("Key", showKey, () => setShowKey((k) => !k))}
        </div>
        <div className="overflow-y-auto px-3" style={{ maxHeight: dockOpen ? "55vh" : 0, transition: reduceMotion ? "none" : "max-height 240ms ease", paddingBottom: dockOpen ? 20 : 0 }}>
          <div className="flex items-center gap-3">
            <div className="w-20 shrink-0" style={{ fontFamily: "Georgia, serif", fontSize: 20 }}><span style={{ fontSize: 14 }}>&#9833;</span> = {tempo}</div>
            <input type="range" min={40} max={200} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} className="w-full" style={{ accentColor: AMBER }} aria-label="Tempo" />
          </div>
          <div className="mt-3 flex items-center gap-2 text-sm">
            <span style={{ color: MUTED }}>Loop bars {loop.a + 1} to {loop.b + 1}</span>
            {loopActive && <button className="text-xs underline" style={{ color: AMBER }} onClick={() => setLoop({ a: 0, b: song.bars.length - 1 })}>whole chart</button>}
          </div>

          <div className="mt-5 flex items-center justify-between text-sm">
            <div>Editing bar {editBar + 1}<span style={{ color: MUTED }}> (tap a bar in the chart to switch)</span></div>
          </div>
          <div className="mt-2 flex gap-2 text-xs">
            <Btn onClick={() => barOp("dup")}>Duplicate</Btn>
            <Btn onClick={() => barOp("clear")}>Clear</Btn>
            <Btn onClick={() => barOp("del")}>Delete</Btn>
            <div className="flex-1" />
            <Btn onClick={() => setEditBar((e) => Math.max(0, e - 1))}>&#8249;</Btn>
            <Btn onClick={() => setEditBar((e) => Math.min(song.bars.length - 1, e + 1))}>&#8250;</Btn>
          </div>
          <div className="mt-3 overflow-x-auto">
            <div style={{ minWidth: 44 + 16 * 19 }}>
              <div className="flex" style={{ paddingLeft: 44 }}>
                {[1, 2, 3, 4].map((b) => <div key={b} className="text-xs" style={{ width: 19 * 4, color: MUTED }}>{b}</div>)}
              </div>
              {ORDER.map((inst) => (
                <div key={inst} className="flex items-center" style={{ height: 24 }}>
                  <div className="text-xs" style={{ width: 44, color: MUTED }}>{INSTR[inst].short}</div>
                  {Array.from({ length: 16 }, (_, k) => {
                    const c = bar[inst][k];
                    const isCur = curBar === editBar && cur % 16 === k;
                    return (
                      <button key={k} onClick={() => setCell(inst, k)} aria-label={`${INSTR[inst].name} beat ${k + 1}`}
                        style={{
                          width: 17, height: 20, marginRight: k % 4 === 3 ? 4 : 2, borderRadius: 3,
                          background: c === "-" ? (isCur ? "rgba(245,165,36,0.25)" : "rgba(255,255,255,0.07)") : c === "g" ? "rgba(245,165,36,0.45)" : AMBER,
                          border: c === "X" ? "2px solid #fff" : "1px solid rgba(255,255,255,0.08)",
                          color: NAVY, fontSize: 10, fontWeight: 700, padding: 0,
                        }}>{c === "X" ? ">" : c === "g" ? "(" : ""}</button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 text-xs" style={{ color: MUTED }}>Tap a cell to cycle: off, hit, accent, ghost.</div>
        </div>
      </div>

      {showKey && (
        <div className="fixed inset-0 z-20" style={{ background: "rgba(0,0,0,0.35)" }} onClick={() => setShowKey(false)} aria-hidden="true" />
      )}
      <aside role="dialog" aria-label="Notation key" aria-hidden={!showKey}
        className="fixed inset-x-0 bottom-0 z-30 max-h-[85vh] overflow-y-auto rounded-t-2xl md:inset-y-0 md:left-auto md:right-0 md:w-80 md:max-h-none md:rounded-none"
        style={{
          background: PAPER, color: INK,
          transform: showKey ? "none" : wide ? "translateX(100%)" : "translateY(100%)",
          visibility: showKey ? "visible" : "hidden",
          transition: reduceMotion ? "none" : "transform 260ms ease, visibility 260ms",
          boxShadow: "0 -8px 30px rgba(0,0,0,0.35)",
        }}>
        <div className="px-4 pb-6 pt-3">
          <div className="flex items-center justify-between">
            <div style={{ fontFamily: "Georgia, serif", fontStyle: "italic", fontSize: 22 }}>How to read the chart</div>
            <button onClick={() => setShowKey(false)} aria-label="Close key" className="h-9 w-9 rounded-full text-lg" style={{ background: "rgba(0,0,0,0.06)" }}>&times;</button>
          </div>
          <div className="mt-1 text-xs" style={{ color: "#6B7683" }}>{usedInsts.length === ORDER.length ? "Every voice on the kit" : "Only what this chart uses"}</div>
          <div ref={keyRef} className="mt-2 overflow-x-auto">
            {showKey && <svg width={key.width} height={key.height} viewBox={`0 0 ${key.width} ${key.height}`} style={{ display: "block" }}>
              {key.shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
            </svg>}
          </div>
          <button onClick={() => setKeyMore((k) => !k)} className="mt-2 text-sm underline" style={{ color: "#4A5666" }}>
            {keyMore ? "Hide note lengths and marks" : "Show note lengths and marks"}
          </button>
          {keyMore && <>
            <p className="mt-3 text-sm" style={{ lineHeight: 1.5 }}>
              Cymbals use x heads, drums use round heads. Everything the hands play shares one stem pointing up; kick and hi-hat foot share a stem pointing down. Each voice keeps its own rests, so a rest in the lower voice means the feet are idle, not the whole kit.
            </p>
            <p className="mt-2 text-sm" style={{ lineHeight: 1.5 }}>
              Beams group notes by beat: one beam is eighths, two is sixteenths. A dot adds half the value. The accent mark means hit harder; parentheses mean a ghost note, played very soft.
            </p>
          </>}
        </div>
      </aside>
    </div>
  );
}

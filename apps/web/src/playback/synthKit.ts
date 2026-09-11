import { drumLevelFor, guideGain, type Kit } from "./kit";

/** Gain of the drum bus. The guide bus starts at the same level, so click and kit balance by default. */
export const KIT_GAIN = 0.8;

/**
 * Placeholder "preview kit": filtered noise bursts and pitch-swept tones
 * built from Web Audio primitives. One shared 2 s noise buffer, two buses:
 * `master` for the drums at 0.8 and `guide` for the click; each has a
 * slider, so either can go to silence while the other plays. Articulations that would change a sample are ignored
 * except for the few that change the envelope (open/half-open hi-hat, choke,
 * bell, cross stick, rimshot).
 */
export function createSynthKit(ctx: AudioContext): Kit {
  const master = ctx.createGain();
  master.gain.value = KIT_GAIN;
  master.connect(ctx.destination);
  const guide = ctx.createGain();
  guide.gain.value = KIT_GAIN;
  guide.connect(ctx.destination);

  const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 2));
  const noise = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;

  let disposed = false;

  /** Exponential decay envelope from `gain` to silence over `dur`, into a bus (the drums' master unless told otherwise). */
  const env = (node: AudioNode, t: number, gain: number, dur: number, bus: AudioNode = master) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.002), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    node.connect(g);
    g.connect(bus);
  };

  const burst = (t: number, dur: number, type: BiquadFilterType, freq: number, q: number, gain: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f);
    env(f, t, gain, dur);
    src.start(t);
    src.stop(t + dur + 0.05);
  };

  const tone = (t: number, f0: number, f1: number, dur: number, gain: number, type: OscillatorType = "sine", bus: AudioNode = master) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + Math.min(dur, 0.12));
    env(o, t, gain, dur, bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  };

  let levels: Readonly<Record<string, number>> = {};
  const hit = (drum: string, t: number, velocity: number, art: readonly string[]) => {
    if (disposed) return;
    const v = velocity * drumLevelFor(levels, drum);
    if (!(v > 0)) return;
    const has = (a: string) => art.includes(a);
    switch (drum) {
      case "kick":
        tone(t, 150, 42, 0.38, v * 1.1);
        burst(t, 0.02, "lowpass", 900, 1, v * 0.5);
        break;
      case "kick2":
        tone(t, 130, 38, 0.4, v * 1.1);
        burst(t, 0.02, "lowpass", 800, 1, v * 0.5);
        break;
      case "snare":
        if (has("crossStick")) { tone(t, 900, 700, 0.06, v * 0.6, "triangle"); break; }
        if (has("rimshot")) {
          burst(t, 0.22, "bandpass", 2600, 0.8, v * 1.0);
          tone(t, 330, 200, 0.08, v * 0.5, "triangle");
          break;
        }
        burst(t, 0.2, "bandpass", 1700, 0.7, v * 0.9);
        tone(t, 230, 170, 0.12, v * 0.45, "triangle");
        break;
      case "tom1": tone(t, 280, 190, 0.3, v * 0.9); break;
      case "tom2": tone(t, 210, 145, 0.35, v * 0.9); break;
      case "tom3": tone(t, 170, 115, 0.4, v * 0.95); break;
      case "floor": tone(t, 135, 85, 0.45, v); break;
      case "floor2": tone(t, 110, 70, 0.5, v); break;
      case "hihat": {
        const dur = has("open") ? 0.35 : has("halfOpen") ? 0.18 : 0.06;
        burst(t, dur, "highpass", 8500, 1, v * 0.5);
        break;
      }
      case "hhfoot": burst(t, 0.04, "highpass", 8000, 1, v * 0.3); break;
      case "ride":
        if (has("bell")) { tone(t, 1250, 1250, 0.6, v * 0.3, "triangle"); burst(t, 0.3, "bandpass", 5600, 3, v * 0.15); break; }
        burst(t, has("choke") ? 0.15 : 0.7, "bandpass", 5600, 2.5, v * 0.3);
        tone(t, 1250, 1250, 0.5, v * 0.12);
        break;
      case "crash": burst(t, has("choke") ? 0.15 : 1.3, "highpass", 3800, 0.5, v * 0.55); break;
      case "crash2": burst(t, has("choke") ? 0.15 : 1.1, "highpass", 4400, 0.5, v * 0.55); break;
      case "china": burst(t, has("choke") ? 0.15 : 1.2, "bandpass", 3000, 0.8, v * 0.6); break;
      case "splash": burst(t, has("choke") ? 0.1 : 0.4, "highpass", 6000, 0.7, v * 0.45); break;
      case "cowbell":
        tone(t, 562, 562, 0.12, v * 0.25, "square");
        tone(t, 845, 845, 0.12, v * 0.2, "square");
        break;
      case "tambourine":
        burst(t, 0.12, "highpass", 7000, 1, v * 0.35);
        burst(t + 0.02, 0.1, "highpass", 9000, 1, v * 0.25);
        break;
      case "clap":
        burst(t, 0.03, "bandpass", 1200, 1, v * 0.6);
        burst(t + 0.012, 0.03, "bandpass", 1200, 1, v * 0.6);
        burst(t + 0.024, 0.15, "bandpass", 1200, 1, v * 0.7);
        break;
      case "aux1": tone(t, 1200, 900, 0.06, v * 0.4, "square"); break;
      case "aux2": tone(t, 600, 500, 0.08, v * 0.4, "square"); break;
      default: burst(t, 0.08, "bandpass", 2000, 1, v * 0.5); break;
    }
  };

  const click = (t: number, accent: boolean) => {
    if (disposed) return;
    const f = accent ? 1700 : 1200;
    tone(t, f, f, 0.035, 0.45, "square", guide);
  };

  const setGuideLevel = (level: number) => {
    if (disposed) return;
    try { guide.gain.value = guideGain(level); } catch { /* a detached node: nothing to hear anyway */ }
  };

  /** The drum level scales the master from its full 0.8, so 100% is the balance the kit always had. */
  const setDrumLevel = (level: number) => {
    if (disposed) return;
    try { master.gain.value = KIT_GAIN * guideGain(level); } catch { /* a detached node: nothing to hear anyway */ }
  };

  // The preview kit has no voice: a spoken count is a click here.
  const say = (_word: string, t: number, accent: boolean) => click(t, accent);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try { master.disconnect(); } catch { /* already gone */ }
    try { guide.disconnect(); } catch { /* already gone */ }
  };

  const setDrumLevels = (next: Readonly<Record<string, number>>) => { levels = next ?? {}; };

  return { hit, click, say, setGuideLevel, setDrumLevel, setDrumLevels, dispose };
}

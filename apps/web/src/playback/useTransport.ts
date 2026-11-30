import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { createSynthKit } from "./synthKit";
import { createSampleKit, sharedSampleStore } from "./sampleKit";
import { createVoiceKit, sharedClipStore, type VoiceKit } from "./voiceKit";
import { createTransport } from "./transport";
import type { CountMode, LoopRange, PlayheadFrame, Transport, TransportState } from "./transport";

export interface UseTransportOptions {
  /** Target tempo in the chart's own unit (as written, so dotted quarters for 12/8); the chart plays at bpm / chartBpm. */
  bpm: number;
  loop: LoopRange | null;
  countMode: CountMode;
  countIn: boolean;
  /** Level of the click and counting voice against the drums, 0 to 1. */
  guideLevel?: number;
  /** Level of the drums, 0 to 1; 0 leaves the click or the voice alone. */
  drumLevel?: number;
  /** Level per drum id, 0 to 1, a drum not named at full; the hi-hat foot follows the hi-hat. */
  drumLevels?: Readonly<Record<string, number>>;
  /** Seconds the counting words move against the click, positive later: the drummer's ear over the measured onset. */
  voiceNudge?: number;
  /** Seconds added to the phone's reported delay before the screen follows the sound, positive later; negative takes back an over-report, never more. */
  screenNudge?: number;
  onFrame?: (f: PlayheadFrame | null) => void;
  /** The count word that just sounded, or null when playback stops. */
  onCount?: (label: string | null) => void;
}

export interface UseTransport {
  state: TransportState;
  play(): void;
  stop(): void;
  toggle(): void;
  /** The chart's opening tempo as written, in its own unit. The rate is the ratio, so the unit cancels; the timeline converts to quarters itself. */
  chartBpm: number;
}

const IDLE: TransportState = { playing: false, countIn: 0, seq: -1, bar: -1, pass: 0 };

type AudioContextCtor = new () => AudioContext;

function audioContextCtor(): AudioContextCtor | undefined {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext;
}

/**
 * Chart playback for React. The AudioContext is created inside play() so it
 * runs under the user gesture that iOS and Chrome require, and is reused for
 * the life of the component. Without an AudioContext (tests, SSR) the hook
 * stays idle and never throws.
 */
export function useTransport(chart: Chart, opts: UseTransportOptions): UseTransport {
  const [state, setState] = useState<TransportState>(IDLE);
  const ctxRef = useRef<AudioContext | null>(null);
  const transportRef = useRef<Transport | null>(null);
  const kitRef = useRef<VoiceKit | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const chartBpm = useMemo(() => barContexts(chart)[0]?.tempo.bpm ?? chart.tempo?.bpm ?? 100, [chart]);
  const rate = opts.bpm > 0 && chartBpm > 0 ? opts.bpm / chartBpm : 1;

  // Dispose the transport when the chart changes or the component unmounts.
  useEffect(() => () => {
    transportRef.current?.dispose();
    transportRef.current = null;
    kitRef.current = null;
  }, [chart]);

  // Close the AudioContext on unmount only.
  useEffect(() => () => {
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx) { try { void ctx.close().catch(() => undefined); } catch { /* ignore */ } }
  }, []);

  useEffect(() => { transportRef.current?.setRate(rate); }, [rate]);
  useEffect(() => { transportRef.current?.setLoop(opts.loop); }, [opts.loop?.a, opts.loop?.b, opts.loop?.aBeat, opts.loop?.bBeat]);
  const spoken = opts.countMode === "beats" || opts.countMode === "counts";
  useEffect(() => { transportRef.current?.setCountMode(opts.countMode); }, [opts.countMode]);
  // Start loading the voice clips as soon as a spoken mode is chosen, so the first beat is a word and not a click.
  useEffect(() => {
    if (!spoken) return;
    try { sharedClipStore().prefetch(); } catch { /* no fetch here */ }
    kitRef.current?.preload();
  }, [spoken]);
  // The kit's two megabytes start arriving as soon as a chart is open, whatever the count mode, so the first bar
  // after Play is the recording and not the placeholder that stands in until a sample has decoded.
  useEffect(() => {
    try { sharedSampleStore().prefetch(); } catch { /* no fetch here */ }
  }, []);
  useEffect(() => { transportRef.current?.setCountIn(opts.countIn); }, [opts.countIn]);
  useEffect(() => { if (opts.guideLevel !== undefined) kitRef.current?.setGuideLevel(opts.guideLevel); }, [opts.guideLevel]);
  useEffect(() => { if (opts.drumLevel !== undefined) kitRef.current?.setDrumLevel(opts.drumLevel); }, [opts.drumLevel]);
  const drumLevelsKey = JSON.stringify(opts.drumLevels ?? {});
  useEffect(() => { if (optsRef.current.drumLevels) kitRef.current?.setDrumLevels(optsRef.current.drumLevels); }, [drumLevelsKey]);
  useEffect(() => { kitRef.current?.setVoiceNudge(opts.voiceNudge ?? 0); }, [opts.voiceNudge]);

  const play = useCallback(() => {
    if (transportRef.current?.state.playing) return;
    let ctx = ctxRef.current;
    if (!ctx) {
      const AC = audioContextCtor();
      if (!AC) return;
      try { ctx = new AC(); } catch { return; }
      ctxRef.current = ctx;
    }
    if (!transportRef.current) {
      const audio = ctx;
      // The sampled kit over the synth, which stays for the click, the unsampled drums and any hit before its sample lands.
      const drums = createSampleKit(audio, createSynthKit(audio));
      drums.preload();
      const kit = createVoiceKit(audio, drums);
      kitRef.current = kit;
      const t = createTransport({
        chart,
        kit,
        now: () => audio.currentTime,
        // The phone's own delay from the clock to the speaker, so the bar on screen moves with the sound, plus what the
        // drummer's ear says the phone got wrong. Absent on some browsers. A nudge can only take back what the phone
        // reports: the transport never lets the screen run ahead of the audio clock, since sound cannot reach the ear
        // before it was scheduled.
        outputLatency: () => {
          const a = audio as AudioContext & { outputLatency?: number };
          return Math.max(0, (a.baseLatency ?? 0) + (a.outputLatency ?? 0)) + (optsRef.current.screenNudge ?? 0);
        },
        onState: setState,
        onFrame: (f) => optsRef.current.onFrame?.(f),
        onCount: (l) => optsRef.current.onCount?.(l),
      });
      const o = optsRef.current;
      t.setRate(o.bpm > 0 && chartBpm > 0 ? o.bpm / chartBpm : 1);
      t.setLoop(o.loop);
      t.setCountMode(o.countMode);
      if (o.countMode === "beats" || o.countMode === "counts") kit.preload();
      t.setCountIn(o.countIn);
      if (o.guideLevel !== undefined) kit.setGuideLevel(o.guideLevel);
      if (o.drumLevel !== undefined) kit.setDrumLevel(o.drumLevel);
      if (o.drumLevels) kit.setDrumLevels(o.drumLevels);
      kit.setVoiceNudge(o.voiceNudge ?? 0);
      transportRef.current = t;
    }
    if (ctx.state === "suspended") { try { void ctx.resume().catch(() => undefined); } catch { /* ignore */ } }
    transportRef.current.play();
  }, [chart, chartBpm]);

  const stop = useCallback(() => { transportRef.current?.stop(); }, []);
  const toggle = useCallback(() => { if (transportRef.current?.state.playing) stop(); else play(); }, [play, stop]);

  return { state, play, stop, toggle, chartBpm };
}

// Hand-maintained TypeScript types for the Bar Line chart model 1.0.
// Keep in sync with schema/barline-chart.schema.json (a generation step
// via json-schema-to-typescript is planned; until then the schema is the
// contract and these types mirror it).

export type Duration = "1/1" | "1/2" | "1/4" | "1/8" | "1/16" | "1/32" | "1/64";

export type DrumId =
  | "kick" | "kick2"
  | "snare"
  | "tom1" | "tom2" | "tom3" | "floor" | "floor2"
  | "hihat" | "hhfoot"
  | "ride" | "crash" | "crash2" | "china" | "splash"
  | "cowbell" | "tambourine" | "clap" | "aux1" | "aux2";

export type Articulation =
  | "accent" | "marcato" | "ghost"
  | "flam" | "drag" | "ruff"
  | "rimshot" | "crossStick" | "rim"
  | "open" | "halfOpen" | "closed" | "bell" | "edge" | "choke"
  | "dead";

export type Notehead = "normal" | "x" | "circleX" | "diamond" | "triangle" | "slash";

/** A metronome mark: `bpm` counts the `unit` (with its `dots`). Default unit 1/4, no dots, so a plain `{ bpm }` is quarter notes per minute. */
export interface Tempo { bpm: number; unit?: Duration; dots?: number }
export interface TimeSignature { num: number; den: 1 | 2 | 4 | 8 | 16 | 32; beaming?: number[] }
export interface Swing { unit: "1/8" | "1/16"; ratio: number }

export interface Note {
  drum: DrumId | string;
  art?: Articulation[];
  sticking?: "R" | "L";
  velocity?: number;
}

export interface Event {
  dur: Duration;
  dots?: number;
  rest?: boolean;
  notes?: Note[];
  tie?: boolean;
  tremolo?: 1 | 2 | 3;
  stemless?: boolean;
}

export interface Tuplet {
  tuplet: { actual: number; normal: number; base: Duration; bracket?: boolean };
  events: Event[];
}

export type VoiceItem = Event | Tuplet;
export const isTuplet = (item: VoiceItem): item is Tuplet => "tuplet" in item;

export interface Voice { stem: "up" | "down"; events: VoiceItem[] }

export interface Bar {
  timeSignature?: TimeSignature;
  tempo?: Tempo;
  section?: string;
  text?: string;
  dynamic?: "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff";
  repeatStart?: boolean;
  repeatEnd?: number;
  ending?: number;
  simile?: boolean;
  voices: Voice[];
}

export interface KitOverride { label?: string; staffPosition?: number; notehead?: Notehead; midiNote?: number }

export interface Tags {
  genre?: string[];
  feel?: "straight" | "swing" | "shuffle" | "halfTime" | "doubleTime" | "latin" | "linear";
  subdivision?: "quarter" | "eighth" | "sixteenth" | "triplet" | "sextuplet" | "mixed";
  techniques?: string[];
  difficulty?: 1 | 2 | 3 | 4 | 5;
  kind?: "groove" | "fill" | "exercise" | "etude" | "song" | "rudiment";
  limbs?: ("RH" | "LH" | "RF" | "LF")[];
}

export interface Rights {
  source: "original" | "imported" | "licensed" | "publicDomain";
  status: "private" | "reviewed" | "published" | "withdrawn";
  author?: string;
  reviewer?: string;
  license?: string;
  territories?: string[];
  importedFrom?: "midi" | "musicxml" | "guitarpro" | "manual";
  notes?: string;
}

export interface Chart {
  schemaVersion: "1.0";
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  createdAt?: string;
  updatedAt?: string;
  tempo?: Tempo;
  timeSignature?: TimeSignature;
  swing?: Swing;
  kit?: Record<string, KitOverride>;
  bars: Bar[];
  tags?: Tags;
  rights?: Rights;
  playback?: { kitPreset?: string; countInBars?: number };
  notes?: string;
  x?: Record<string, unknown>;
}

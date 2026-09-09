-- Practice that counts, 1.1 (docs/releases.md section 4): a day can be
-- counted with Play never pressed. Two things write a practice row now besides
-- a completed pass: I practiced this today, one tap that marks the day by
-- hand (M3-19), and the practice timer, which adds minutes (M3-49). The
-- drum-coach's rule for both is that only a played pass knows a tempo: a tap
-- is a claim and the timer is a clock, and writing the dial's number as a
-- tempo would invent one nobody played and widen a range that will be read as
-- progress. So a row with no passes may carry no tempo at all, and a row that
-- has passes must carry all three.
--
-- Two changes to practice_days:
--
-- 1. bpm_low, bpm_high and bpm_last become nullable, with one check that ties
--    them to passes: all three null, or all three present, and null only while
--    passes is 0. The range checks already in place pass a null through, and
--    bpm_high >= bpm_low is null (not false) when either side is null, so they
--    stay as they are.
-- 2. logged, a boolean defaulting to false, is the hand mark. Rows written
--    before this migration read as not logged, which is true of them.
--
-- Nothing is backfilled and no row changes: every existing row has passes
-- above 0 and all three tempos, which the new check accepts. Apply before the
-- build that carries the tap and the timer: that build sends logged and null
-- tempos, and PostgREST refuses a column it does not know with a 400, which
-- the sync queue treats as a permanent refusal and drops (M3-28).

alter table public.practice_days
  alter column bpm_low drop not null,
  alter column bpm_high drop not null,
  alter column bpm_last drop not null,
  add column logged boolean not null default false,
  add constraint practice_days_tempo_with_passes check (
    (bpm_low is not null and bpm_high is not null and bpm_last is not null)
    or (bpm_low is null and bpm_high is null and bpm_last is null and passes = 0)
  );

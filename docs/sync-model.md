# Sync model

How account data moves between devices. The decisions come from
`docs/m2-accounts-architecture.md`; this note is the short version the code
follows. Slice 1 built the storage side; the queue and the sign-in flow are
slice 2.

## What syncs

- Per chart, under the account: loop, bpm, count mode, count-in, counts, bar
  numbers. One `chart_settings` row per chart id.
- Global, under the account: the guide level, one `preferences` row; and the
  last chart opened, one `last_chart` row. They were one row until slice 4;
  now each has its own `updatedAt`, so opening a chart on the phone and
  nudging the guide level on the laptop no longer overwrite each other.
- Favourites: one row per chart id with a boolean. Removing a favourite writes
  `false`; the row stays, so removal syncs like any other write. Favourites
  sync since slice 3: the heart on a card or a chart writes the local store,
  the write is queued like a chart setting, and the same latest-write-wins rule
  settles two devices that disagree.
- Practice days: one `practice_days` row per chart per local calendar day,
  with passes, seconds, the lowest and highest tempo and the last completed
  pass's tempo. Recorded from the pass counter since slice 4, signed out
  included; merged across devices, never replaced (see below).
- Device only, never synced: drum labels (the default depends on the viewport),
  play side, keep awake.

Signed out, all of this still works and nothing leaves the device.

## Records and timestamps

Every synced record carries `updatedAt`: milliseconds since the epoch from the
client clock, set when the record's content changes and left alone when the
same content is saved again. It is the latest-write-wins key. The server adds
`synced_at`, its own time of the write, as the tie-breaker.

On the device the records live in localStorage under `barline.settings.v2`
(per chart), `barline.prefs.v2` (guide level), `barline.lastchart.v1` (last
chart), `barline.favourites.v1` (per chart), `barline.practice.v1` (per chart,
per day) and `barline.device.v1` (device only). The first load on a device
with v1 keys copies them into the v2 layout once, stamps the copies with the
migration time, and leaves the v1 keys as they were. A `lastChartId` still
sitting in `barline.prefs.v2` from an earlier build moves into
`barline.lastchart.v1` once, keeping its stamp, and never over a record that
is already there.

## Latest write wins

Per record, whole record. The side with the later `updatedAt` replaces the
other; on a tie the server copy stays. There is no field-level merge: if one
device changes the loop and another the count mode for the same chart, the
later save wins both.

A trigger clamps `updated_at` to at most five minutes ahead of the server
clock, so a device with a wrong clock cannot win every conflict for ever.

Remote records are validated on arrival with the same functions that validate
localStorage (`validateRemoteChartSettings`, `validateRemotePreferences`,
`validateRemoteLastChart`, `validateRemoteFavourite`,
`validateRemotePracticeDay`). A record that fails is dropped, never applied.

## Practice days merge

Practice history is the exception to latest write wins. A day's row from two
devices becomes one row with the larger totals (passes and seconds each take
the larger value), the wider tempo range (the lower low, the higher high) and
the last tempo of whichever pass completed later, by the row's own `lastAt`.
The merge is commutative and idempotent, so it does not matter which device
syncs first or how many times a row is merged (`mergePracticeDays`, tested in
both orders and with itself).

The merge runs on the device, not in the database. The table is a plain
upsert target, so a queued practice row is held back until the pull has run:
the pull brings the account's copy, `applyRemotePracticeDay` merges it into
the stored row, and the merged row is what goes up. Pushing before the pull
would overwrite what another device added to the same day.

A pass is recorded when the transport's pass counter goes up, that is when
the loop has played through to the end; Stop mid-pass records nothing, and a
loop change mid-play starts a fresh pass. Days are the device's local
calendar date. The row is stamped with the time of the write like any other
record, but the stamp only breaks ties; the content is always the merge.

## Practice pull cursor

`pullAll` takes `practiceSince`, the newest `synced_at` the device has seen
for that account's practice days, and the adapter asks only for rows synced
after it; the reply carries the newest `synced_at` it returned as the next
cursor. The cursor is kept per user beside the outbox under
`barline.outbox.v1`. The first pull after a sign-in has no cursor and reads
every day, so days recorded while signed out meet the account's copies; a
sign-out clears the cursor for that user. A reload with a stored session
keeps it, since everything recorded while signed in was queued.

## Queue rules (slice 2)

- Local store first. Every write lands in localStorage, then in an outbox
  queue in localStorage. The queue is created only when someone is signed in.
- Upserts coalesce per record: a second change to the same chart replaces the
  queued one; ten passes on one chart in a day are one queued row.
- Flush on sign-in, on the `online` event, on becoming visible, and two seconds
  after a local write. Push, then pull.
- Backoff with a cap. A 401 refreshes the session and retries. A 403 drops the
  item and reports it, because it means a policy bug, not a transient fault.
- Queue entries carry the user id. Another user signing in on the same device
  quarantines the old entries.
- First sign-in: pull everything, then per record: both sides, latest wins;
  only local, push; only remote, apply. A new account uploads the local store.

## Playback never waits

Nothing under `apps/web/src/playback/` imports the sync module (a test greps
for it). No await sits between the user gesture and audio start. Remote
hydration is a state update, never awaited before first render. While a chart
plays, remote changes to its loop, bpm and count mode wait until stop.
Practice passes are recorded by a React effect that watches the pass counter
the transport already publishes; nothing under `playback/` changed for it and
nothing runs in the scheduler. Signed out or unreachable means zero network
calls, and the Supabase client is imported lazily, so first paint never loads
it.

## Deleting an account

`public.delete_my_account()` deletes the signed-in user's auth row; the foreign
keys cascade to every table. The client then signs out, clears its queue and
keeps its local data.

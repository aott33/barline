# Sync model

How account data moves between devices. The decisions come from
`docs/m2-accounts-architecture.md`; this note is the short version the code
follows. Slice 1 built the storage side; the queue and the sign-in flow are
slice 2.

## What syncs

- Per chart, under the account: loop, bpm, count mode, count-in, counts, bar
  numbers. One `chart_settings` row per chart id.
- Global, under the account: guide level, last chart id. One `preferences` row.
- Favourites: one row per chart id with a boolean. Removing a favourite writes
  `false`; the row stays, so removal syncs like any other write. Favourites
  sync since slice 3: the heart on a card or a chart writes the local store,
  the write is queued like a chart setting, and the same latest-write-wins rule
  settles two devices that disagree.
- Practice sessions: append-only rows with a client-generated id.
- Device only, never synced: drum labels (the default depends on the viewport),
  play side, keep awake.

Signed out, all of this still works and nothing leaves the device.

## Records and timestamps

Every synced record carries `updatedAt`: milliseconds since the epoch from the
client clock, set when the record's content changes and left alone when the
same content is saved again. It is the latest-write-wins key. The server adds
`synced_at`, its own time of the write, as the tie-breaker.

On the device the records live in localStorage under `barline.settings.v2`
(per chart), `barline.prefs.v2` (global), `barline.favourites.v1` (per chart)
and `barline.device.v1` (device only). The first load on a device with v1 keys copies them into the v2 layout
once, stamps the copies with the migration time, and leaves the v1 keys as
they were.

## Latest write wins

Per record, whole record. The side with the later `updatedAt` replaces the
other; on a tie the server copy stays. There is no field-level merge: if one
device changes the loop and another the count mode for the same chart, the
later save wins both.

A trigger clamps `updated_at` to at most five minutes ahead of the server
clock, so a device with a wrong clock cannot win every conflict for ever.

Remote records are validated on arrival with the same functions that validate
localStorage (`validateRemoteChartSettings`, `validateRemotePreferences`,
`validateRemoteFavourite`). A record that fails is dropped, never applied.

## Queue rules (slice 2)

- Local store first. Every write lands in localStorage, then in an outbox
  queue in localStorage. The queue is created only when someone is signed in.
- Upserts coalesce per record: a second change to the same chart replaces the
  queued one. Sessions append.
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
Practice sessions are written on stop, never in the scheduler. Signed out or
unreachable means zero network calls, and the Supabase client is imported
lazily, so first paint never loads it.

## Deleting an account

`public.delete_my_account()` deletes the signed-in user's auth row; the foreign
keys cascade to every table. The client then signs out, clears its queue and
keeps its local data.

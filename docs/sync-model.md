# Sync model

How account data moves between devices. The decisions come from
`docs/m2-accounts-architecture.md`; this note is the short version the code
follows. Every slice is in: slice 1 built the storage side, slice 2 the queue
and the sign-in flow, slices 3 and 4 favourites and practice days, and M3
added the drummer's own charts through the API. Where this note and the
decision record differ, this note describes the code.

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
- Practice days: one `practice_days` row per chart per local calendar day per
  device, with passes, seconds, the lowest and highest tempo and the last
  completed pass's tempo, and since 1.1 a `logged` mark. Recorded from the pass
  counter since slice 4, signed out included; since 1.1 also from the practice
  timer (seconds, no pass and no tempo) and from I practiced this today (the
  mark alone). Only a played pass writes a tempo, so the three tempos are null
  on a row no pass has touched (migration 0005). Each device's row is its own
  record; counts are summed across devices for display, never merged into one
  row (see below).
- The charts a drummer writes: one `charts` row per chart, the whole document
  with its title, rights source, `updatedAt` and `deletedAt`. Written through
  the API, read from the database, latest write wins per chart, deletion sent
  as `deletedAt`. See Private charts below.
- Device only, never synced: drum labels (the default depends on the viewport),
  play side, keep awake, the device id, the id of the account that last signed
  in here (so a different account can be asked about the data on the device),
  Not now on the home screen hint, and the practice finder's answers and pad
  toggle. The device id names this device's practice rows and travels only
  inside them; the rest never leaves.

Signed out, all of this still works and nothing leaves the device.

## Records and timestamps

Every synced record carries `updatedAt`: milliseconds since the epoch from the
client clock, set when the record's content changes and left alone when the
same content is saved again. It is the latest-write-wins key. The server adds
`synced_at`, its own time of the write, as the tie-breaker.

On the device the records live in localStorage under `barline.settings.v2`
(per chart), `barline.prefs.v2` (guide level), `barline.lastchart.v1` (last
chart), `barline.favourites.v1` (per chart), `barline.practice.v1` (per chart,
per day, per device), `barline.charts.v1` (the drummer's own charts) and
`barline.device.v1` (device only). The first load on
a device with v1 keys copies them into the v2 layout once, stamps the copies
with the migration time, and leaves the v1 keys as they were. A `lastChartId`
still sitting in `barline.prefs.v2` from an earlier build moves into
`barline.lastchart.v1` once, stamped 0 (that stamp belonged to the guide level
as much as to the chart, so any last chart the account holds wins, while an
account with none still receives it), and never over a record that is already
there.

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

## Practice rows: per device, summed on read

Practice history is the exception to latest write wins, and the rule is
plain: each device's row is its own record, and counts are summed across
devices. A row is one chart, one local calendar day, one device (the
`device_id` is a random id the device makes once and keeps in
`barline.device.v1`). Only the device that owns a row ever adds passes to it,
so two devices practicing the same chart on the same day are two rows, and
neither can lose the other's passes. The practice view and the library add
the rows up per day on the device (`sumPracticeDays`): passes and seconds are
summed, logged is true when any device says so, the range is the lowest low to
the highest high of the devices that played a pass, the last tempo is that of
whichever device's last pass completed latest, and the library's Practicing
list takes the latest day on any device. Two copies of the same device's row
merge by larger totals and wider range; the mark alone follows the later write
stamp, so an undo of I practiced this today survives a round trip through the
account instead of being put back by the copy that still says yes. A row an
undo has emptied (no passes, no seconds, not logged) stays in the store and
syncs, so the undo reaches the other devices, and every screen skips it. Five passes on the phone and three on the
laptop read as eight, whichever synced first (tested in both orders).

Two copies of the same device's row can still meet: the device's own and the
account's, after a push whose reply was lost, say. Those merge by larger
totals (passes and seconds each take the larger value), wider tempo range
and the later last tempo, by the row's own `lastAt` (`mergePracticeDays`,
commutative and idempotent, tested in both orders and with itself). A row
pushed twice or pulled back therefore never inflates. Rows of different
devices are never merged with each other; `coversPracticeDay` and the outbox
slots all key on chart, day and device.

The merge runs on the device, not in the database. The table is a plain
upsert target keyed on user, chart, day and device, so a queued practice row
is held back until the pull has run: the pull brings the account's copies,
`applyRemotePracticeDay` merges the copy of this device's row into the stored
one and stores other devices' rows beside it, and only then does this
device's row go up.

A pass is recorded when the transport's pass counter goes up, that is when
the chart or the loop has played through to the end; Stop mid-pass records
nothing, and a loop change mid-play starts a fresh pass. Days are the
device's local calendar date. The store's change notice names the exact row
(chart, day, device), so a pass that completed at 23:59:59 and is queued at
00:00:00 still goes up under its own day. The row is stamped with the time of
the write like any other record, but the stamp only breaks ties; the content
is always the merge.

## Practice pull cursor

`pullAll` takes `practiceSince`, the newest `synced_at` the device has seen
for that account's practice rows, and the adapter asks for rows synced after
it less one minute; the reply carries the newest `synced_at` it returned as
the next cursor. The minute is the overlap window: `synced_at` is `now()` in
the writing transaction, which is its start time, and the row becomes visible
only at commit, so a pull that runs between the two would move the cursor
past a row it never saw. Re-seeing a row is free, since the merge is
idempotent. The cursor is kept per user beside the outbox under
`barline.outbox.v1`, and it moves only when every row the pull returned was
written to storage; a row that could not be stored is pulled again next time.
The first pull after a sign-in has no cursor and reads every row, so rows
recorded while signed out meet the account's copies; a sign-out clears the
cursor for that user, and so does another user signing in over them, since
rows recorded meanwhile were never queued for the first user's account. A
reload with a stored session keeps it, since everything recorded while signed
in was queued.

## Queue rules (slice 2)

- Local store first. Every write lands in localStorage, then in an outbox
  queue in localStorage. The queue is created only when someone is signed in.
- Upserts coalesce per record: a second change to the same chart replaces the
  queued one; ten passes on one chart in a day on this device are one queued
  row.
- Flush on sign-in, on the `online` event, on becoming visible, and two seconds
  after a local write. Push, then pull.
- Backoff with a cap. A 401 refreshes the session and retries. A 403 drops the
  item and reports it, because it means a policy bug, not a transient fault.
- Queue entries carry the user id. Another user signing in on the same device
  quarantines the old entries.
- First sign-in: pull everything, then per record: both sides, latest wins;
  only local, push; only remote, apply. A new account uploads the local store.

## Sign-in by link

The email carries a six-digit code and a link. The link is completed by
`completeLinkSignIn` in the adapter before the hash router runs, and only
on the device that asked for the code: the adapter looks for the pending
sign-in record (`barline.signin.v1`, written when a code was requested and
good for ten minutes) and, without one, does not create the client at all,
so the tokens in the URL are never exchanged and no session exists. The
account screen then shows "That link was not requested on this device. Ask
for a code here." Either way main.tsx strips the fragment from the address
bar before anything renders. The rule closes login CSRF: a crafted link
cannot sign a device into an account it did not ask for.

Send again waits sixty seconds after any send, counting down in the button
from the controller's `codeSentAt`, so a re-render or a reload does not
reset it.

## Row limits and the pull size

Migration 0003 bounds every row (chart and device ids of at most 64
characters, loops of at most 256 bytes, practice days of at most 86400
seconds and 10000 passes on a day between 2020 and tomorrow) and caps each
account at 2000 chart settings, 2000 favourites and 20000 practice days
(`enforce_row_caps`, a before-insert trigger; an upsert of a row the account
already holds is let through, so an account at the cap can still update).
The app validates the same bounds before it writes, so a real account never
sees them; they are there for a script with the public key.

`pullAll` asks each table for an explicit range of `PULL_LIMIT` (1000) rows,
the API's page size. A table that fills it may hold more, and the snapshot
comes back `truncated`; the controller then applies nothing, reports "Too
much data to sync; contact support." and schedules no retry (the next flush
trigger tries again). Applying a page as if it were the whole would make the
device push its own copies over rows it never saw.

`pullAll` names the user it is for, as every push does, and is refused with
`SyncError("signed_out")` when the session belongs to someone else, so a
user switch during a flush can neither file writes under the wrong account
nor apply the wrong account's rows here.

A refresh the server answered with 400, 401 or 403 ends the session (the
controller signs out with a message). A refresh that got no answer is
offline; any other status (429, 500) is an unknown failure: the controller
keeps the session, waits and retries with backoff.

The response headers for the hosted app, the Content-Security-Policy among
them, live in `apps/web/vercel.json`; see `docs/accounts-setup.md`.

## Private charts

A chart a learner writes (M3) is a `PrivateChartRecord`: a client-generated
uuid, a title, the chart document, `rightsSource` (`original` or
`imported`), `updatedAt` and `deletedAt`. It syncs like a favourite, one
record per chart, latest write wins on `updatedAt`, with three differences.

- Writes go through the API, not the database. `pushChart` sends the record
  to `PUT /charts/{id}` on the Bar Line API with the session's access token as
  a bearer; the API verifies the token, runs the schema and the nine rules,
  and writes the row as the service role with the owner taken from the
  token. A chart that fails there comes back as 422 naming the rules and
  bars; the device validated before queueing, so a 422 is a bug and is
  dropped and reported like a 403, never retried. 401 refreshes and retries;
  no answer is offline and waits. A body can never choose its owner, and an
  id another account already holds is refused (409) rather than taken over.
- Reads come straight from Supabase under row-level security (`listCharts`),
  with a cursor on `synced_at` less the same one-minute overlap as the
  practice pull. Every row goes through `validatePrivateChartRecord`, which
  checks the shape and runs the chart through the same nine rules; a row
  that fails is dropped, never applied.
- Deletion is soft. `deleteChart` calls `DELETE /charts/{id}`, which sets
  `deleted_at` on the owner's row and leaves it there, so every device sees
  the deletion on its next pull and a device that missed it cannot bring the
  chart back by pushing an older copy. A later `pushChart` with a newer
  `updatedAt` restores it: latest write wins, deletion included. The owner
  may remove the row for good from the database (own-row delete); the API
  never does.

The database holds the line on its own: 1 to 120 characters of title, at
most 64 KB of chart, `rights_status` always `private`, an imported chart
never published, and 200 charts per account (`enforce_row_caps`, an upsert
of a chart the account already holds is let through). A soft-deleted chart
keeps its slot until the owner removes it.

Chart sync is on only when the build carries `VITE_BARLINE_API_URL`
(`chartSyncEnabled`); without it My charts stays on the device, nothing is
queued and no chart call is made. The API origin must also be named in
`connect-src` in `apps/web/vercel.json`, or the browser blocks the write
before it leaves; see `docs/accounts-setup.md`.

On the device the charts live in `barline.charts.v1` (`apps/web/src/myCharts.ts`),
one entry per id holding the record without its id, which is the key. Every
read runs `validatePrivateChartRecord`, so an entry whose document does not
pass the nine rules is dropped rather than shown or pushed. `updatedAt` moves
only when the content changes (title, rights source, deletion or the document
itself, compared with the key order ignored, since a chart that went through
the database comes back with its jsonb keys reordered). A save on a device
that already holds 200 charts is refused with the same cap the account
enforces, a soft-deleted chart keeping its slot on both sides. Deleting sets
`deletedAt` and keeps the row. Every write announces itself as a settings
change of kind `chart_doc` naming the id, which is how the library re-reads
and how the queue hears about it.

The queue slot is one per chart id (`chartDoc:<id>`), so a burst of saves on
one chart is one write and a deletion replaces the save queued before it.
Chart writes are not batched: each goes to the API on its own call with the
session's access token, so one chart the API refuses is dropped alone. A 401
refreshes the session and retries with the new token; a 422 (the chart failed
validation there, which is a bug, since the device validated before queueing),
a 409 (an id another account holds, or the account at its cap) and any other
4xx are dropped and reported once as "This chart could not be saved to your
account" followed by the API's own line. A delete the account answers 404 goes
quietly: the chart is not there, which is what the delete wanted.

The pull runs on the same flush as the settings pull, through `listCharts`
with its own cursor per user, kept beside the practice cursor under
`barline.outbox.v1`, and the same one-minute overlap. Then per chart: both
sides, latest wins; only remote, apply; only local, push, but only after a
full list (no cursor), since from a cursor a chart the list did not return
means nothing. A remote copy that says what the device already says under an
older stamp is adopted, not pushed back, as the other records do. The first
sign-in handover covers charts: a device that holds only charts is still
asked, Keep and upload sends them, and Start fresh (and Sign out and clear
this device) removes them with the other account-synced stores.

Download my data carries the charts in `charts`, whole records, and Import
puts them back by the same latest-write-wins rule, a deletion included; a
file written before My charts simply has no `charts` list and imports as
before.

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

## The data file: download and import

Download my data writes `barline-data.json`: one `SyncSnapshot` (preferences,
last chart, chart settings, favourites, practice days) with the drummer's own
charts beside it in `charts`. Signed in it is what the account holds; signed
out it is what the stores on this device hold, in the same shape, so a device
with no account can be backed up and restored.

Import my data reads such a file back into the device (`importDataFile` in
`apps/web/src/sync/dataFile.ts`). Every record goes through the same
validators that check a row from the account, and the local stores are
written by the same rules a pull uses: latest write wins per record, so a
record older than the copy here, or saying what is already here, is skipped;
practice rows merge by the practice-day rule, this device's own rows with its
own, and rows of other devices stored beside them and summed on read. A chart
record for a chart this build knows has its loop bounded by the chart's bars
and dropped when outside (the record is kept), as loading does; for a chart
this build does not know the loop is kept by shape and bounded when the chart
is next opened, which is how a pulled record is treated too. The result is
one line: "Imported 9 records, 3 skipped." A file that is not JSON, or JSON
of another shape, is "not a Bar Line export" and nothing is written.

What the import changed is announced with source "import": screens re-read
it as they would a remote write, and, signed in, the sync queue sends it as
it would a local one, so the changed records reach the account through the
normal push and the unchanged ones send nothing. The one exception is
practice rows of other devices, announced as "remote" and not queued: a
pull from the cursor could not show this device whether the account's copy
of such a row is larger, so a queued upsert might shrink it. They count in
this device's sums at once, and they reach the account on the next full pull
(the first after a sign-in), merged with the account's copy as any local row
the pull did not return.

## A shared device

The device record (`barline.device.v1`) remembers the id of the account that
last signed in on it. When a different account signs in, or when the first
account ever signs in on a device that already holds chart settings,
favourites, practice or charts of their own (the guide level alone does not
count), the controller holds the first sync and puts the question in the state
(`handover`, with `previousAccountId` null in the second case): keep the
loops, tempos, favourites and practice saved here, or start fresh. The
screen adds "If this is not your data, choose Start fresh." Until
it is answered no backend call is made, Sync now does nothing, and the
device works as it does signed out (passes are recorded, settings saved and
queued). Keep and upload proceeds as any first sign-in: pull, then per
record latest wins, and what is only here goes up. Start fresh removes the
account-synced stores (chart settings, preferences, last chart, favourites,
practice history and the drummer's own charts) and the new account's queued writes, keeps the device-only
record (labels, play side, keep awake, the device id) and the other account's
quarantined queue, then pulls. Either answer records the new account as the
device's. The same account signing in again, and the first sign-in ever on an
empty device, ask nothing. Download my data while the question is open writes
what the device holds, so a copy can be kept before starting fresh.

Sign out and clear this device (`signOutAndClear`) is for the shared kit:
it removes the account-synced stores and the user's queued writes and
cursor, keeps the device record, then signs out. The next drummer signs in
to an empty device and nothing of the last one is uploaded under them.

## Deleting an account

`public.delete_my_account()` deletes the signed-in user's auth row; the foreign
keys cascade to every table. The client then signs out, clears its queue and
keeps its local data.

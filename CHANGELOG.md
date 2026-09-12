# Bar Line changelog

What changed for a drummer, release by release. Newest first. This is the record
a bug report is checked against: the menu footer in the app names the version a
phone is running, and every version here says what it added, changed and fixed.

How it works:

- Every merged change adds a line under **Unreleased**, in plain words, under
  Added, Changed or Fixed. The dated, id-keyed log at the foot of
  `docs/backlog.md` is the working history and stays as it is; this file is the
  release record and never names a backlog id.
- A release is one commit that moves the Unreleased lines under a new heading
  with the version and the date, and sets the same version in
  `apps/web/package.json` (the menu footer reads it). Merging it to main tags the
  merge `v<version>` and publishes a GitHub release with that section as its
  notes (`.github/workflows/release.yml`); a version with no heading here fails
  that job rather than shipping a bare tag.
- Numbers: 1.0.x is a fix or a small improvement to 1.0; 1.1 is the next named
  release from `docs/releases.md`, Practice that counts. Early access, everything
  before 1.0, carries no number by decision.

## Unreleased

### Added

- A chart you wrote or photographed now says which limbs it works, the way a
  catalogue chart does, worked out from the notes rather than asked for. It is
  written when you save and nothing shows it yet; the practice finder is what
  will read it.

- Photo a sheet: photograph the paper sheet you already wrote and it opens in
  the editor as a chart, with the bars the reader was unsure of banded so you
  can check those first. Correct it against the paper, name it, and Save keeps
  it; leave without saving and nothing is kept. The chart is checked against
  both validators and the editor's own rules before you see it, and a sheet
  with notation the editor cannot hold is
  refused with a plain sentence rather than half read. It is switched on for
  one account while it is tested, every read has a spending limit, and the
  photo itself is never kept.
- Photo a sheet has a limit for the day as well as for each sheet, counted on
  the server rather than on the phone, so a signed-in account someone else
  picked up cannot run up a bill. Past the day's limit it says there have been
  enough sheets for today and reads nothing.
- New chart offers Take a photo and Choose a photo as two separate ways in,
  on a phone. Asking for one or the other is a demand, not a preference: with
  it a phone goes straight to the camera and never shows your library, and
  without it a phone can go straight to your library and never offer the
  camera. Neither on its own is the choice you actually have.
- Fixed the question about leaving unsaved work, which was drawn underneath
  the editor's own controls, so part of it was hidden and the way out that
  keeps nothing could not be reached. It takes the controls' place while it is
  up, and that way out is now last and full width, where a thumb aiming for
  Save will not find it.
- Leaving the editor with work you have not saved now asks first, with Save
  and leave, Stay, or Leave without saving. A chart read from a photo lives
  nowhere until you save it, so one stray tap on the way back used to end a
  good read.
- Fixed the spacing of the New chart sheet, which ran its buttons and its
  line to the edge of the screen, and the waiting line, which was drawn in
  the colour the app uses for something going wrong.
- Photo a sheet moved behind New chart. It sat in the row with Search and New
  chart, which left the search box showing about a word and a half on a phone.
  New chart now asks which way you want to make one, and only where you have
  both.
- While a photo is being read, the line counts the seconds, so a wait that
  takes a while looks like work rather than a screen that has stopped. It also
  says it can take a minute, because it can; it used to say a few seconds,
  which was not true of a real sheet.
- A sheet that takes a while to read is no longer thrown away part way
  through. The reader waited for the whole answer in one go and gave up at a
  fixed point; it now reads the answer as it arrives, so a slow sheet is a
  slow sheet rather than a failure.
- The account screen says when writing is included in your account. It only
  appears for an account that pays, and nothing is held back from anyone else:
  there is nothing to buy yet, and every account writes as many charts as it
  did before.
- A long or busy sheet is read all the way to the end. The reader had room for
  about half of one, and would have stopped part way and said it could not
  finish, on the sheets most worth photographing.

### Fixed

- A photographed sheet that starts with a pickup now plays it in the right
  place. A pickup is the short bar before the first full one, and the app has
  no way to write a bar shorter than the rest, so it arrived as a full bar
  with the notes at the front. Played on a loop, that put the pickup three
  beats early on every pass. It is now written at the end of its bar, rests
  first, leading into bar 1, which is what a pickup means. A short bar in the
  middle of a sheet is left where it is, because that is a misreading and
  moving it would hide it.

- A photographed sheet is no longer turned away for being doubted. The reader
  used to refuse a whole sheet when it was unsure of half the bars, which threw
  away sheets that were mostly right and said nothing you could act on. Doubt
  is what the banding is for: the bars it is unsure of are marked and you check
  those first. What turns a sheet away now is a sheet that lost part of itself,
  because a wrong note is on the page in front of you and a missing drum line
  just looks like silence. Each of those says what to do about it instead of
  saying it was not sure.
- A pickup bar no longer counts against a sheet. It is short on purpose, and
  counting it went against most beginner homework.

- A photographed sheet no longer loses whole drum lines, or gets refused for
  losing them. When the reader wrote a drum's line at one note value and said
  the bar was at another, that line was thrown away and the bar marked as
  needing a check. The two say the same thing, note for note, so the line is
  now kept and the bar is read at whatever its lines agree on. A sheet where
  that happened in several bars used to come back refused.

- A sheet the reader will not hand over now says in the server log which bars
  it doubted and what was wrong with them, so a sheet that keeps coming back
  can be worked out instead of photographed again. The log carries the shape
  of the reading only: how many bars, which ones, and how long a row came as
  against how long it needed to be. Nothing from the sheet itself.

- A photographed sheet keeps the note values you drew. The reader was never
  told how to read a note value, only where a notehead sits on the staff, so
  it worked out the rhythm from how far along the paper each note was drawn.
  On a bar written the ordinary way, as eight eighth notes beamed in two
  groups of four, it took the gap in the middle for a barline, split your bar
  in two, and then stretched the eighths into quarters so each half added up.
  The groove came back at half the speed you wrote it, and nothing was marked
  for you to check. It now reads a beam as a beam, never stretches a note to
  fill a bar, and treats a gap as a gap rather than a barline.
- A sheet read at medium or high effort no longer fails before it starts. The
  reader gave the model twenty seconds to say something, which is less than it
  spends thinking, so the better-quality settings were the ones that could not
  work. When a read does time out it now says so plainly instead of failing in
  a way that looked like a lost connection.
- A photo that does not come back no longer says you are offline when you are
  not. It is the one call that runs for a minute, so it is the one that can die
  part way while everything else on the page is loading fine, and being sent to
  check your wifi helps nobody.

## 1.1.18, 11 September 2026

The Update row works on a page nothing was holding back.

### Fixed

- The menu's Update row could show a new build and then do nothing when
  tapped. It happened when the page was not under a worker's control, so the
  new build did not have to wait and had already taken over. The tap now
  reloads onto it. Older builds still have the old row, so for this one
  update close the app and open it again.

## 1.1.17, 11 September 2026

Clean addresses.

### Changed

- Links no longer carry a # in the middle. A chart is at barline.io/chart/...
  and every screen has a plain address, so a link you send reads as finished
  and a refresh stays where you were. Every old link with the # keeps
  working. A shared chart keeps its # on purpose: the chart travels inside
  the link and never reaches our server.

## 1.1.16, 11 September 2026

Each drum has its own level.

### Added

- Each drum in the chart has its own level under Sound: Off, Quiet, Full,
  then boosts up to twice Full for a drum that sits too far back. Turn the
  kick off to play it yourself, or everything but the snare down to hear the
  ghost notes. Remembered for that chart on this device, and the drums you
  moved are named at the top of the section. The whole-kit slider is called
  Kit.

## 1.1.15, 11 September 2026

The practice sheet, tidied.

### Changed

- The practice sheet reads faster. Each note under a control is a line or
  two, the keyboard hints sit together under Screen, and the Sound section
  no longer calls the kit a preview or says the drums are made in the
  browser, which stopped being true in 1.1.10.
- The tempo buttons run edge to edge as one row: Written and Tap tempo the
  same width, 50% and 75% between them, slowest first. Whole chart and
  Clear loop are one row the same way.
- The View and Screen switches match the dock's: the name with ON or OFF
  under it, three across for View and two for Screen, edge to edge. "Play
  button on the right" is "Play on the right".

## 1.1.14, 11 September 2026

How early the page turns is yours to set.

### Added

- You can set how early the page turns to the next line. It is under Next
  line in the practice sheet, after Loop: a second by default, in tenths of
  a second up to three, and zero turns as the bar starts. It is kept on this
  device.

### Changed

- The tempo control in the practice sheet is a row like the timer's, minus,
  the number, plus, instead of a slider. A thumb scrolling through the sheet
  could brush the slider and change the tempo without meaning to. Tap the
  number to type one.

## 1.1.13, 10 September 2026

The next bar comes into view before it starts, and the repeat signs have a name.

### Fixed

- On a chart of several lines the page now scrolls to the next line while the
  bar before it is still playing, about a third of a bar early, and back to
  the top the same way when the loop goes round. It used to scroll once the
  new bar had started, so you were reading it late, worst on the way back to
  bar 1.
- The two thick bars with dots now have a name and an explanation. Notation
  help calls the row Repeat sign and says which way to go and that the number
  above the closing sign is the total; the repeat bar and the endings rows say
  what to do too. All three are in the words page under Marks on the page.


The kick on a phone, second go.

### Fixed

- The kick is louder, on a phone and on a desktop. The recording is nearly
  all sub-bass, which a phone cannot play and a small speaker barely can, so
  the old made-up kick was easier to hear than the real one. The real one now
  carries a low note a speaker can hold, at the level the old kick had, with
  the beater's click on top and a limiter so the click does not hold the rest
  down. The hi-hat sits a touch under the snare now, where it does in a room.
  If the kick is now too much, the Drums level in the practice sheet turns the
  whole kit down.
- The first kick of a chart was the old synthesised sound, because the
  recording had not arrived yet when Play was tapped. The kit is fetched when
  the chart opens now, so the first bar is the recording.

## 1.1.11, 10 September 2026

The kick you could not hear on a phone.

### Fixed

- The kick drum was missing on a phone. The recording is almost all low end,
  which a phone speaker cannot play, so a groove came out as hi-hat and snare
  with nothing underneath. The beater's attack is mixed back in now, and the
  floor toms get a touch of the same, so they carry on a phone the way they do
  on headphones.

## 1.1.10, 10 September 2026

Real drums.

### Added

- Real drums. The kit you hear is recorded now, not made up by the phone: a
  kick, snare, three toms, two floor toms, hi-hat closed, half open and open,
  the pedal, ride and bell, two crashes, a china and a splash, each with a
  soft, a middle and a hard stroke, and two recordings of each so a run of
  eighths does not repeat one hit. A closed hat stops an open one. The
  recordings are Naked Drums by Wilkinson Audio, and Credits in the menu says
  so. Cowbell, tambourine and clap are still the old sound, since the library
  does not have them.

### Changed

- The line about being free while Bar Line is in early access is off the landing
  page and the menu. It promised two things at once, that today is free and that
  signing in before some future date keeps it free for good, and the second one
  is not a decision that has been made. Nothing about what you pay has changed:
  there is still nothing to pay and no way to pay it. The menu still says nothing
  is stored on our servers unless you sign in, because that one is true.
- The picture that shows up when you send a Bar Line link says practice, the way
  the rest of the app does.

## 1.1.9, 10 September 2026

The pass counter counts your passes.

### Fixed

- Looping a bar counts every time you play it. On a chart written with a
  repeat, which is nearly all of them, looping one bar used to count one pass
  for every four times round, so the dock said 2 when you had played it ten
  times. Practice days from before this keep the numbers they were given.

## 1.1.8, 10 September 2026

Shorter words on What we are building.

### Changed

- What we are building says where 1.1 got to in one line instead of three.

## 1.1.7, 9 September 2026

The squares, the way a contribution graph draws them.

### Changed

- In the last eight weeks, every day is a faint tile with a thin edge, the way
  a contribution graph draws them, so you can see the grid even on the days
  you did not play, and a small legend under it runs from less to more.

## 1.1.6, 9 September 2026

Your last eight weeks as squares, and 1.1 is done.

### Added

- Your last eight weeks as squares, under the list on the Practice screen and
  off until you turn them on. More colour is more minutes, an outline is a day
  you logged by hand, and a tap on a square shows what you did that day. The line under
  it says how far your tempo moved on one chart, not how many days you were
  away. No streak, ever.
- Come back after two weeks away and the Practice screen tells you the tempo
  you finished at last time, and to start a little under it.

## 1.1.5, 9 September 2026

Looping part of a bar on a chart with a repeat.

### Fixed

- Looping part of a bar works on a chart with a repeat. The loop showed the
  right two beats on the staff but played the whole bar over and over, because
  a repeated bar comes round more than once and only the last time through was
  being cut short. The playhead also stops at the loop's edge now, where before
  it ran a little past it to the next note.

## 1.1.4, 9 September 2026

The app is two words now: Bar Line.

### Changed

- The app is called Bar Line, two words. Run together as one word it was being
  misread, and it is two words in music anyway: the line at the end of a bar.
  The web address is unchanged, so every link you have sent and every home
  screen app keeps working.

## 1.1.3, 9 September 2026

Drum words: what every word means, in one place.

### Added

- Drum words, in the menu: what every word means, from beat and bar to ghost
  notes and the levels, grouped the way you meet them rather than
  alphabetically. One line each, with a sentence on how it feels or what to
  practice under it.

### Changed

- The Key says what each mark means, not only what it is called. Marks and
  signs are a list now, the drawing beside the words rather than a row you
  scroll sideways.
- What we are building no longer lists tapping a word on a chart. The words
  are one page instead.

## 1.1.2, 9 September 2026

The timing nudges reach further.

### Changed

- The Voice and Screen timing nudges under Sound reach 300 milliseconds either
  way rather than 150: the voice needed more in testing, and Bluetooth
  headphones can run later than 150 on the screen side.

## 1.1.1, 9 September 2026

Tune the timing by ear.

### Added

- Tune the timing by ear. Under Sound in the practice sheet, Voice moves the
  counting words against the click and Screen moves the bar on screen against
  what you hear, in steps of ten milliseconds either way, for a phone whose
  spoken counts sit a shade off or for headphones that run late. Both stay on
  the phone they were set on, and both change while a chart plays.

## 1.1.0, 9 September 2026

Practice that counts: your whole week of practice on one screen, and the
practice you did with Play never pressed, logged. The rest of the 1.1 list
follows in later 1.1 versions.

### Added

- See what you have practiced and when, without opening each chart. Practice,
  in the menu, lists every day newest first with each chart under it, the
  chart's name over what the day knows, and one line above for the past week.
  Each row opens that chart's own history, and a chart's history links back to
  every chart.
- Log a session in one tap, for the practice you did away from the app. I
  practiced today, first in the chart's practice sheet and on the landscape
  icon row, marks the day; it writes no passes and no tempo, so the day reads
  logged by hand, and a pass later that day takes over. Undo stays beside it
  all day.
- A practice timer, with a target in minutes. Type the minutes or step them,
  any whole minute from 1 to 60, then Start; the clock counts down to the
  target the way a phone's timer does, and the minutes land on that day's row
  as they pass. Pause stops the clock, a reset ends the session and keeps what
  was played. At the target one short sound plays and the clock keeps going,
  counting what is over. A timer nobody stopped stops itself at twice its
  target and asks whether to keep those minutes. It belongs to the chart it
  started on and shows by name on any other.
- Your first month: twelve charts in the order a teacher hands them over,
  starting on the quarter-note hi-hat beat. A chart in the month says where
  it sits above its title, and at the end of the chart a card says when you
  are ready to move on and which chart is next, with a button to open it. New
  here in the library, and Just starting in Help me choose, both start you on
  chart 1. The library's own list is unchanged.
- Update in one tap from the menu. A new version installs in the background
  and used to wait until every window of the app was closed, so an app left
  open on a phone looked stuck on the old one. Now the menu's first row reads
  Update to the new version while one is waiting, and one tap restarts the app
  on it. The app also looks for a new version every hour while it is open and
  each time it comes back to the front.

### Changed

- The tempo is a number you type: tap it in the dock or in the editor and the
  phone's number pad comes up. The minus and plus beside it still move it by
  one, or by five while held.
- The chart screen's head is the chart's own: the timer's minutes, the bar
  waiting for its loop partner and a pass that could not be saved now show in
  one line on the dock's handle instead of above the notation. What comes
  next in your first month is the last part of the How to practice this card
  rather than a card of its own, and Play is the only amber button on the
  screen.
- The money beat is called just that; its second line still says what it is.

### Fixed

- In landscape the practice sheet no longer repeats the dock's icon row at
  its top, which had pushed the tempo slider off the bottom of the sheet.

## 1.0.8, 8 September 2026

Help me choose fits the phone, and Delete where you can find it.

### Changed

- Delete is on the chart screen, in the row under your own chart, instead of
  behind the editor's menu. It still asks first. The row reads Edit, Send,
  Delete: three short words, since three long ones did not fit a phone.

### Fixed

- Help me choose no longer grows wider than the phone when a chosen answer is
  a long one, which pushed the Menu button off the right edge. A long answer
  trims to three dots instead.

## 1.0.7, 8 September 2026

The counting voice on the beat, a Drums level, and the screen that stays on.

### Added

- A Drums level beside the click and voice level in the practice sheet. Drums
  down to nothing leaves the click or the counting voice on its own, for
  practicing to a metronome; it stays on the phone it was set on.

### Fixed

- The counting voice sits on the beat. A click is heard the instant it starts
  and a spoken word is heard where its vowel opens, a few hundredths of a
  second in, so each word now starts that much ahead of its beat. And a word
  stops the moment the next one starts, so sixteenths read as "1 e and a"
  instead of a smear.
- The bar and the count word on screen move when the sound reaches your ear.
  A phone can take a tenth of a second to get sound out, and the screen now
  allows for what the phone reports.
- The screen stays on while a chart is open, playing or not, so you can play
  from it to your own metronome; and when the phone lets the wake lock go on
  its own, the app asks for it again at once. The toggle is Keep screen on.

## 1.0.6, 8 September 2026

The home screen icon, and one more line on the roadmap.

### Changed

- What we are building lists, under 1.1, an update in one tap from the menu
  when a new version is ready.

### Fixed

- The home screen icon on Android fills its shape, round or squircle, instead
  of sitting as a small dark square inside a white circle.

## 1.0.5, 8 September 2026

Two words on the report screen.

### Changed

- The two choices at the top of Report a problem are Problem and Idea, half the
  width each, instead of one long label and one short one.

## 1.0.4, 8 September 2026

Report a problem, from the menu.

### Added

- Report a problem, in the menu: one choice between something wrong and an
  idea, one box, Send. It goes straight to the person who makes Barline with
  the app version and the screen you were on, and nothing else about you. No
  account needed. The crash screen offers it too.

## 1.0.3, 8 September 2026

The unslop audit, Add to home screen on Android, and the counting voice on the beat.

### Changed

- The landing page's three points are plain text under the one sentence, not
  three boxes in a row, and the roadmap's Building now card has no bar down its
  left edge.

### Fixed

- Add to home screen on Android: the app now catches the browser's install
  offer even when it arrives before the page has drawn, so the hint is one
  button that opens Chrome's own install dialog. Where a browser makes no
  offer, the hint says where the option lives on that phone (the browser menu
  on Android, Share on an iPhone) instead of telling every phone to tap Share.
- The counting voice lands on the beat. Every recorded count word carried a few
  hundredths of a second of room tone before the voice, so the spoken count
  trailed the drum it named. The recordings are trimmed.

## 1.0.2, 8 September 2026

The feedback from the kit.

### Changed

- The tempo buttons in the dock and in the editor move by 1 on a tap and by 5
  at a time while held. On a keyboard the arrow keys nudge by 1, or by 5 with
  Shift.
- Edit this chart and Send this chart sit in a row under the notation that
  spans the page, half each on a phone and at the left edge on a PC, instead
  of floating in the middle.

### Fixed

- Numbers everywhere are lining figures, so a tempo of 80 no longer reads as
  "8o" at arm's length in the tempo mark, the time signature or a title.

## 1.0.1, 8 September 2026

Three things from the first look at the site on a PC.

### Changed

- How to practice this is as wide as the chart, so on a PC it lines up with the
  notation, and it folds to its heading: open on a level 1 or 2 chart, closed on
  the rest, one tap either way.

### Fixed

- On a PC the library's chips (Catalogue, Mine, Favourites and the kinds) wrap
  onto a second row instead of scrolling off the edge where a mouse could not
  reach them.
- On a wide screen the roadmap's three sections sit side by side, Shipped,
  Building now and Later, instead of leaving a hole under Building now.

## 1.0.0, 8 September 2026

The release where the lesson loop closes: a teacher writes a chart at the lesson,
names it, says what to do with it and sends one link, and the student opens it on
their phone with the tempo and the loop already set, with no account and no signal.

### Added

- Write a beat on your phone: eighths and sixteenths, 4/4, 3/4, 6/8 and 12/8,
  repeat marks, the hands on up stems and the feet on their own, ghost notes,
  flams, cross-stick and which hand plays, and any catalogue beat as the start of
  your own with Edit a copy.
- A name for a chart, asked once on the first save, and a line under the title
  that says whether it is saved.
- A line from your teacher on a chart, headed How to practice this, in the editor
  and on the chart screen.
- Send a chart with one link. It carries the tempo and the loop; the student
  opens it with no account, taps Keep, and has it in their own charts.
- Every chart you write says where it is saved: on this device only, saving to
  your account, or in your account.
- Once you have opened Barline, it opens again with no signal, and the counting
  voice still counts.
- Help me choose: three questions and a short list to practice.
- Twenty-two new catalogue charts, reviewed by a drum teacher: the money beat as
  its own chart at level 1, an eight bar phrase with fills in bars 4 and 8, snare
  fills, a fill around the kit, pad studies, a hi-hat foot groove and more. 47
  charts at five levels.
- Beginner charts open with the counts and the drum names showing.
- The metronome and the count-in land on the beat in 6/8 and 12/8, four clicks a
  bar rather than twelve.
- Every library row says its level in a word, and a by-level list reads from
  either end: Easiest first or Hardest first.
- A header above the library list says which list it is and how many charts it
  holds.
- A public page, What we are building, reached from the menu and the landing
  page, with a tick on everything that is in the app now.
- The menu on the landing page too, so a first visit has the same way around as
  every other screen.

### Changed

- One dock on the chart screen, with Back, Favourite, History, Key and Rewind
  behind the handle. The practice sheet closes on a pull down, a tap outside it,
  the handle or Escape.
- The editor opens one bar at a time with the preview following it, the tempo in
  the dock, repeats as one line, and Delete chart in the menu.
- The library is one list with one row of controls: search and New chart on one
  row, then Catalogue, Mine, Favourites, Practicing and the kinds as chips. The
  conventions sheet is out of the library.
- The teacher's buttons sit under the notation, so the first system comes up the
  phone first.
- What free means, in writing: you pay to write, reading is free, and everyone
  who signs in during early access keeps everything Barline does today.
- Practice, not practise, everywhere.

### Fixed

- A share link of a few thousand empty bars no longer hangs the phone that opens
  it: a chart is bounded at 200 bars and 64 events in a voice, with caps on its
  title, notes and bar labels.
- A pull at the top of the practice sheet no longer reloads the page.
- A chart that stops validating does not vanish in silence; the library says how
  many charts it could not read.
- A sign-in link opens the app even when the account service is slow.
- A write the account will never accept is dropped and reported once, not retried
  forever behind a waiting state.
- A chart service outage no longer holds back settings, favourites and practice
  history.
- Asking for a second sign-in code straight after the first says to wait a
  moment rather than blaming the email address.
- A rest in the feet's voice no longer sits on the hi-hat foot's line.

## Early access, to 6 September 2026

No version number, by decision. What was live before 1.0: proper drum notation on
a phone, with the counts and the drum names; loop any bar, slow it down and hear
the counts out loud; a catalogue of charts at five levels, favourites and a
practice history per chart; sign in with an emailed code and have your loops,
tempos, favourites and practice days follow you to your other devices; the first
cut of the editor and My charts; the landing page, the app bar and the menu; and
the first security review, which bound a sign-in link to the device that asked
for it.

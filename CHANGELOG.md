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

### Fixed

- The libraries Bar Line is built with are on their patched versions,
  including the one that checks your sign-in. Nothing looks different.
- The tools that build and test Bar Line are on their patched versions too.

### Changed

- Bar Line's code is licensed MIT, the whole repository rather than only the
  engraver, so it can be published as open source. The drum samples keep their
  own CC BY 4.0 licence and their credit on the Credits screen.
- A problem you report from the app is filed on the public repository, where
  you can follow it, once the repository is public. The report screen now
  says so before you send it, so leave out anything you would not want seen.

## 1.3.1, 18 September 2026

The library keeps your filter when you open a chart and come back.

### Fixed

- The library remembers what it was showing when you open a chart and come
  back. Set a filter, tap a chart, find it is not the one you wanted, press
  back: the filter, the search and the order are where you left them. The
  search field and the order flip were lost the same way. It is this tab only,
  so the next time you open the app the catalogue is the catalogue again.

## 1.3.0, 18 September 2026

Finding a chart is one thing now. A filter button at the top of the library
slides up a sheet that asks, in a drummer's words, which charts, what level,
what you want to work on, what music, and whether you are at a kit or a pad.
They all apply together. Help me choose is inside that sheet rather than a page
of its own, and answering it sets the rows, so you can see what you just asked
for.

### Changed

- The library has a filter sheet, and it is the only thing that narrows the
  list. The top of the page is a search field, a plus for a new chart and a
  filter button; the button slides a sheet up from the bottom holding four
  rows: which charts (the catalogue, yours, favourites, the ones you are
  practicing), level, what the chart is, and what music it is for. They all
  apply together, so level 1 and 2 funk grooves of your own is one list rather
  than a choice between four. The button at the foot tells you how many charts
  you are about to see before you tap it, and the line above the list says
  which shelf you are standing on. Help me choose is the first thing inside the
  sheet instead of a row in the menu.
- Every level says what you can play at it, in the sheet and on the Drum words
  page. Level 4 and 5 used to read Advancing and Advanced, which told a drummer
  nothing standing beside each other.
- The filter sheet keeps the keyboard inside it while it is open, the way the
  menu does, so Tab no longer walks off onto the charts behind it.
- The filter sheet asks what you want to work on, in a drummer's words: keeping
  a steady beat, my feet, fills and breaks, making it sound less stiff, faster
  hands, reading music. It replaces the row that asked what a chart is, which
  was the same question in a cataloguer's words and reached the same charts. If
  the shelf you are on holds something none of those six names, it is offered
  beside them, so a drill you wrote yourself is still one tap away.
- The sheet knows whether you are at a kit or a pad. Pick a pad and you get only
  what two hands can play on a snare, read from the notes themselves rather than
  from a label, and it stays set until you change it, because a drummer sat at a
  pad on the train is sat there for the whole session.
- Answer that you are just starting and the twelve charts of your first month sit
  at the top of the list, in the order a teacher hands them over. That card used
  to live on a screen that no longer exists.
- Help me choose opens inside the filter sheet instead of taking you to another
  page, and answering it sets the filters. Say you are just starting and the
  Level row reads Levels 1 and 2 when you go back to it, which is the app
  showing you what you just asked for. Every answer says how many charts it
  would leave you with, and an answer that would leave you none says what is in
  the way instead of a nought, so you know which of your answers to loosen. The
  questions used to quietly drop your last answer rather than show you an empty
  list, and there is no need for that now the rows are under your thumb.
- A chart with no style written on it, which is every rudiment in the library,
  turns up under any music you ask for. Asking for faster hands in anything but
  rock used to return nothing at all. A paradiddle is not rock and is not jazz;
  it is played in both.
- Help me choose is easier to read. The three questions are one card with a row
  each, the one you are answering opens in place under its own row, and the
  answers carry a dot where one answer is taken and a tick box where several
  are. It was three loose cards of the same weight before, which made the
  questions hard to tell from one another and the one you were on hard to find.
  It is the same card the library's filter sheet uses, so the two screens ask
  for a choice the same way.

### Fixed

- The app's icon shows beside the site in a search result, and the name above
  the link reads Bar Line. Every icon the page offered was one a search engine
  could not fetch or was too small for it to use, so it drew its own globe, and
  the name was being guessed from the web address instead of read.

## 1.2.2, 17 September 2026

Practice opens on the squares, with the long list of days gone. The twelve
charts of your first month are one page, in order, with the one you are on
marked.

### Added

- Your first month is a list you can see whole. Under Continue in the library,
  once you have opened a chart in the month, a row named Your first month
  opens the twelve in order: a number, the chart, one line on what is new in
  it, the word "here" on the chart you opened last, the tempo you left a
  practiced chart at, and the ride beat under After the month. The "4 of 12"
  line at the top of a chart opens the same page, and Help me choose offers
  it beside Start here. Going back to chart 7 from chart 8 is one tap.

### Changed

- Practice is the squares now. The last eight weeks are drawn as soon as you
  open the screen, with no button to show them, and the day by day list of
  every chart is gone: tapping a square still opens that day and what you
  played, and each line still goes to that chart's own history, where every
  day it was ever played is listed. Come back after longer than eight weeks
  and the screen says those weeks have nothing on them and points at each
  chart's own history, rather than drawing you a grid of blanks.

## 1.2.1, 16 September 2026

The Key explains rests, dots, ties and tuplets. The buttons under your own
chart sit in two rows. A crash over a hi-hat prints as two notes.

### Added

- Notation help now lists the rests in the chart, straight after the drums:
  each rest value with its name and how long to wait in the chart's own
  counting, and a line on reading rests when the hands and the feet are
  written on their own stems.
- Notation help also explains a dot after a note, a tie, and the 3 or 6 over a
  group of notes, each drawn the way the chart writes it, when the chart has
  one. What a dot and a tie mean is on the Drum words page too.

### Changed

- On a chart of your own, Edit has the top row to itself and Duplicate, Send
  and Delete sit three across under it, Delete the same size as its
  neighbours. On some phones the old row put Delete alone on a second line,
  stretched across the page.

### Fixed

- A crash and a hi-hat struck together on one stem printed as one shape.
  The crash now sits just across the stem, the way a printed chart sets two
  notes a step apart, with its ledger line reaching across, and the same
  holds for any two drums a half space apart, a snare with a low tom too.

## 1.2.0, 16 September 2026

Your own charts: duplicate them, say what they are, find them in Help me
choose, keep a copy, and write a shuffle.

### Added

- Duplicate a chart. On a chart of your own, Duplicate sits beside Edit and
  makes a copy with everything on it, then opens the editor asking for a name
  with the title selected, so last week's sheet with one note moved is a
  backspace, a character and a nudge. The copy is at the top of My charts.
- Each chart of your own says when you last sent it, under the row and in My
  charts: "Sent 12 September", or "Sent today, 3:40 pm". It is the moment the
  link left this phone, not a word about whether it arrived, and a chart you
  never sent says nothing.
- Keep a copy. After your first five days of practice, the library offers
  once to download a file with your practice, your charts and your settings
  as they are that day, the same file as Download my data. One tap downloads
  it, Not now puts it away, and either way the offer does not come back.
- Your own charts turn up in Help me choose. They sit under the catalogue's
  list as Your charts, newest first, and answer what your notes can say: a
  beat with a kick is My feet, a chart in one voice is Reading music, and a
  hands-only snare study is there with the pad toggle on. A chart you wrote
  has no level, so it shows at every level.
- Say what a chart of yours is and what music it belongs to. On a chart you
  wrote, under Edit and the other buttons, two questions as chips: Groove,
  Fill, Rudiment or Exercise, and the music, Rock and pop, Funk and soul and
  the rest. Both are optional. Once answered they fold to one line, "A
  groove. Rock and pop.", with Change. Help me choose answers with them: a
  chart you called a fill turns up under Fills and breaks.
- The practice timer says whose minutes they are. While a timer runs, one
  line under the clock says the minutes count for the chart it was started
  on, even if you open another. On another chart it says the minutes stay
  there, that Start here starts a new timer, and that Stop ends it.
- A chart you wrote now says what it counts in, quarters, eighths or
  sixteenths, worked out from the notes when you save, the way a catalogue
  chart does. Six catalogue charts had that word wrong and now read the
  same rule: a fill in sixteenths over an eighth groove counts in sixteenths.
- Triplets in the editor, so you can write a shuffle. A bar now has a third
  grid beside 8ths and 16ths, Trips, three cells to a beat, and the counts
  read 1 trip let. Tapping Trips on a bar of eighths swings it: the beat
  stays and the and moves to the third cell, which is the shuffle. The
  shuffle, the jazz ride and the half-time shuffle from the catalogue now
  open in the editor. A bar that mixes straight beats with a triplet beat,
  and sextuplets, still wait.

### Changed

- The timer's reset arrow is now a Stop button, in a word, beside Pause.
  Pause holds the minutes and Stop ends the session and keeps them. That is
  what the arrow always did. Only the picture said start over.

### Fixed

- A chart of your own read only its tempo in My charts once it had been saved
  in 1.1.20. The row now reads the bars, the meter, the tempo, when it saved
  and where it lives again.

## 1.1.20, 15 September 2026

A chart you can print, and a target in passes.

### Added

- Print a chart. Print is in the dock's tools on every chart, and on a chart
  somebody sent you, and opens the chart as one page: black on white, the
  title and the teacher's words on it, nothing that only means something on a
  screen, and fitted to A4 and Letter alike. The browser's own print window
  does the rest. A long chart goes onto a second page between lines rather
  than shrinking.
- A chart you wrote now says which limbs it works, the way a catalogue chart
  does, worked out from the notes rather than asked for. It is written when
  you save and nothing shows it yet; the practice finder is what will read it.
- A target in passes. Above the practice timer's number, choose Minutes or
  Passes. Under Passes the number is how many times through you mean to play,
  ten to start with, and the Loop button counts them while the chart plays:
  "pass 4 of 10", then "10 passes done" with the timer's short sound, then it
  keeps counting. Bumping the tempo between passes keeps the count. Minutes
  work exactly as before.

## 1.1.19, 12 September 2026

Nothing in the app moved. The plan and the promises did.

### Changed

- The promise that signing in during early access keeps everything free
  permanently is withdrawn. Nothing is charged for today and no date is set for
  anything to be. Reading the whole catalogue, writing your own charts and
  sending them by link are free. The 1.0 notes said otherwise and that line is
  corrected.
- The roadmap no longer lists reading a chart from a photo of a paper sheet.
  It was built, tried on real handwritten sheets and it did not read them well
  enough to keep, so it is off the plan rather than sitting under Later as
  something to wait for. Nothing in the app changes: the ways a chart gets in
  are still writing one yourself and keeping one someone sent you.
- Once you have something worth keeping, what the roadmap says you will be
  offered is a download of everything on the device, where it used to say you
  would be offered a sign in. A file needs no account and the button already
  works. Named under Later with it: sets of your own charts, duplicating a chart
  to change one thing, and a list of what you sent and when.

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
  who signs in during early access keeps everything Bar Line does today.
  No longer true, corrected 12 September 2026. The early access commitment was
  withdrawn on 10 September and the permanent promise struck on 12 September.
  Nothing is charged for and no date is set. The published 1.0 notes still carry
  the original sentence, because a tagged release is not rewritten.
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

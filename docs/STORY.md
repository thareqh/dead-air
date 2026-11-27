# DEAD AIR — Story Bible and Full Script

Status: rewritten for clarity after playtest feedback ("the story is not clear"). Everything here is original to this project.

## 1. The story in one minute

**1987.** Halden Ridge is a radio monitoring station high on a mountain. In
October the night operator picks up a voice on a dead frequency. It copies
whatever is said near any microphone in the building, in the speaker's own
voice. Then it starts answering, and calling people by name in the voices of
people they trust. One by one, over a single snowed-in winter, all nine staff
walk off into the dark to answer it. The station chief, Aldous Renn, wanted
one more word from his dead wife and listened longest; what is left of him
still walks the building. It is blind. It finds people by sound.

**1994.** Mara Voss restores old tapes for a living. Her younger brother Toby
was the station's junior technician. A cassette arrives in the post, sent from
a station that has been sealed for seven years. Toby's voice: *"I'm still up
here. Come and get me."* Under the hiss, where only an archivist would look,
a second recording: Toby whispering, *"Whatever calls you in my voice, it
isn't me. It can't see. It hears. Don't come. And if you do, don't make a
sound."* She goes anyway.

**What the player always knows.** Who she is (the opening film), why she is
there (to find Toby), what is in the building and its one rule (it hunts by
sound; it copies voices to lure people), and what to do next (the objective
line, always on screen in play, says what and why).

**The question the game answers.** Is Toby alive, or was the first message the
thing using his voice? (The thing. Toby's real last tape, found in Chapter 3,
explains how to silence it. The endings are the two ways to do that.)

## 2. The opening film (about 1 min 50 s; skippable, even the first time)

Built in the engine: `src/story/Cinematic.ts` frames and lights the shots,
`src/data/sequences.json` → `opening` times the cuts, captions and voices.

| Time | Shot | What it tells |
|---|---|---|
| 0:00 | Black. *Halden Ridge Monitoring Station. 19 December 1987.* | Where and when |
| 0:05 | The switchboard room by torchlight (the real room the player will search). Toby whispers into the recorder: *"Mara. It's the nineteenth. I'm the last one left."* | Toby, alone, the last |
| 0:13 | A door creaks. The torch swings to the doorway: the creature stands in it, head rolled over. *"It's here."* The torch dies. | The threat, seen once |
| 0:20 | Black. *That winter, all nine people at Halden Ridge disappeared. The official cause was an avalanche. No one was ever found.* | The cover story |
| 0:31 | *February 1994.* Mara's desk at night, lamp and blind-light: the clipping (NINE MISSING AT MOUNTAIN RADIO STATION), the padded envelope postmarked Halden Ridge, a cassette labelled *MARA, play me, 19.12.87* | Who she is, what arrived |
| 0:45 | Play. Toby: *"Mara. It's me. It's Toby. I'm still up here. I know how that sounds. Come and get me. Please."* | The hook |
| 0:59 | The hiss rises; under it, Toby whispering the warning (above) | The rule of the game |
| 1:17 | The drive: snow streaming at the headlights, wipers, the car radio: *"The pass road to Halden Ridge remains closed tonight."* Mara: *"Seven years, Toby. I'm coming."* | Her choice |
| 1:31 | The gate and its sign in the headlights. Engine off, lights off; only the red beacon blinking on the mast up on the ridge. DEAD AIR. | Arrival, title |

Then play begins inside the service door (`ch1_intro`): the door bangs shut
behind her, she calls *"Hello? Is somebody on this floor?"*, and somewhere far
down the corridor a door bangs in answer. *"Power first. Then I find you."*
That line she just spoke is the one the thing records: in the Chief's office
she finds a tape of her own voice saying it, and a man answering "Somebody
is." (`ch1_own_voice`).

## 1b. Told plainly (2026-11-20)

Playtest: "so random and abstract: the story of the creature, why it turned out like that". The
creature's identity and what happened to Renn used to be hinted in optional tapes on the last floor.
Now each floor answers one question with a beat the player cannot miss, and the pause screen keeps a
plain-words summary of what has been learned ("What I know", `journal.1`-`journal.5` in
`src/data/strings.en.json`).

| Floor | The question | How it is told |
|---|---|---|
| Ground floor | What is it? | It wears Aldous Renn's station badge on a cord (`ListenerBody.addBadge`). Mara reads it the first time she sees it close (from the locker as it passes) or when it is first seen under the red lamp: "A. RENN — STATION CHIEF. It was the chief." |
| B1, the archive | Where did the voice come from, and what did it want from him? | The answer-day reels (the vault code puzzle) now say it outright: the voice answers him as his dead wife, Ellen; Marchetti: "Ellen died in March, Aldous. That isn't her." Then Mara: "It answered him in his dead wife's voice." |
| B2, staff quarters | How did he become that, and why is it blind? | Toby's real tape T13 (needed to go on) is his full account: the dead frequency, Ellen's voice, Renn stopping eating and sleeping, taping his eyes, then blinding himself to hear her better; it lives in him now and keeps the voice of everyone who answers it. Silence starves it. |
| Transmitter hall | How do I end it? | Renn's own tape T14 plays from his desk as she arrives ("I've taped my eyes. I hear her better in the dark."). In the cage, after the master reel speaks, Mara spells out the choice; Toby's note N20 says it in plain words. |

## 2b. Background for the writers (now told in the game, see 1b)

- The voice is not a broadcast. It has no transmitter. It exists only in what
  is said aloud near it, and it is carried by whoever speaks to it most.
- It owns only the words people give it. Everyone who kept talking to it was
  taken into the signal: their voice remains, the person is gone.
- Renn lost his wife Ellen in March 1987. When the voice answered in her
  voice, he never stopped asking it questions. He became its carrier: the
  Listener. Blind, hollow, humming the tone in his chest.
- Toby worked out the rule (silence starves it) and stopped speaking on
  23 November. He lasted longest. On 19 December he broke silence once, on his
  own terms, to record a tape for Mara. The thing has used his voice since.
- The master reel in the Transmitter Hall holds every voice it took.

Themes: listening versus being heard; grief; the cost of wanting an answer.

## 3. Characters

| Name | Role (1987) | Fate |
|---|---|---|
| Mara Voss | Player. Sound archivist, 34, in 1994 | Player's choice |
| Aldous Renn | Station chief, 58 | Became the Listener |
| Ilse Marchetti | Senior engineer | Gone 13 Dec |
| Dr. Halima Okonjo | Signals analyst | Gone 16 Dec |
| Piotr Lasko | Night-shift operator | Gone 8 Dec |
| Ruth Ansel | Archivist | Gone 10 Dec |
| Gideon Fairweather | Maintenance mechanic | Gone 23 Nov (first) |
| Noreen Castellanos | Cook and quartermaster | Gone 4 Dec |
| Samir Dvorak | Relief radio operator | Gone 2 Dec (tried for the road) |
| Toby Voss | Junior technician, 22, Mara's brother | Gone 19 Dec (last) |
| Mr. Pell | Authority contact, 1994 (voice/letter only) | — |

## 4. Timeline, 1987

| Date | Event |
|---|---|
| 14 Mar 1961 | Station commissioned (brass plaque in reception) |
| 28 Oct | Lasko logs a carrier on 5.170 MHz, with a voice under it |
| 2 Nov | Staff confirm it copies anything said aloud near any microphone |
| 3 Nov | Renn restricts his office, forbids reporting to the Authority |
| 9 Nov | "Answer day": it says something nobody said. It says "Aldous" |
| 12 Nov | Ansel pulls the three answer-day reels for the Chief |
| 23 Nov | Snow closes the road. Fairweather vanishes. Toby stops speaking |
| 2–16 Dec | Staff vanish one by one |
| 6 Dec | Marchetti floods the sublevel to drown the transmitter feed |
| 19 Dec | Toby records his last tape |
| Jan 1988 | Station sealed. Official cause: exposure after an avalanche |

## 5. Codes and solutions (never random, always readable in the world)

| Lock | Solution | Where the player learns it |
|---|---|---|
| Chief's office keypad (Ch1) | 1403 | Tape T04 ("the day this station went on air") + brass plaque "Commissioned 14 March 1961" |
| Archive vault (Ch2) | 091187 | Reels T07, T08, T09 threaded in the order given by the green logbook N08 |
| Toby's locker (Ch3) | 2608 | Postcard N13 (Mara's birthday, 26 August) + Mara's spoken line |
| Drain valves (Ch3) | Wheels 3, 1, 4, 2 | Pump-room pipe diagram + N16 + tape T12 ("follow the pipe, not the numbers") |
| Fuse box (Ch1) | 5 A lighting, 15 A door locks, 30 A heating; selector to EAST | Wiring diagram inside the panel door + N05 |
| Consoles (Ch4) | Match waveforms: low, mid, high | Visual overlap on the scope + N19 |

## 6. Chapter scripts

Speaker tags: MARA (spoken aloud, quietly), TAPE, VOICE (the Early Voice, in
borrowed voices). Mara speaks rarely; she knows how sound carries.

### Prologue: the opening film

See section 2. The old playable road prologue (glovebox, generator shed) is
cut: the film tells the same things in under two minutes, and play starts
inside the station where the threat is.

### Chapter 1 — Reception and Offices (about 10 minutes)

Goal, as the player reads it: "Restore the power: find the three missing fuses", then "Fit the
fuses in the fuse box", then "The stairwell door is open. Go down to find Toby".

The chapter is built so that the threat is there for most of it, and the story happens in play.

1. **Arrival** (`ch1_intro`). The service door bangs shut behind her. MARA, calling out: "Hello?
   Is somebody on this floor?" Far down the corridor a door bangs in answer. MARA: "Power first.
   Then I find you." Door plates and a fire plan by the door say where everything is.
2. **First contact** (`ch1_walkpast`), when she picks up her first fuse or after about two minutes.
   The stairwell door at the east end bangs open from below and the thing comes up. It walks the
   whole corridor, past every door, to the service door, and goes out. Hint: "It can't see you. It
   hears you. Keep still, keep quiet, or hide in a locker." It is merciful this once (it will not
   open a locker). If she hides in the locker alcove as it passes, it stops beside her and says, in
   her own voice: "Somebody is." (`ch1_it_passes`).
3. **The hunt.** From then on it comes back every minute or so, by the service door or up the
   stairs, whichever is out of her sight. It patrols, investigates sounds, searches hiding places,
   and leaves if it finds nothing. The first time it calls out, it is in Toby's voice: "Mara?"
   Her thought, as a subtitle: "(It isn't him. He said it would use his voice.)"
4. **Her own voice** (`ch1_own_voice`, the Chief's office, code 1403 from tape T04 and the brass
   plaque). Tape T03 plays her own "Hello? Is somebody on this floor?" and a man answering
   "Somebody is." MARA: "That's my voice. It's been listening to me." The tape was loud: it comes
   for it within seconds.
5. **Power** (`ch1_power`). Three fuses in the utility-room box. MARA: "Lights. And the lock on the
   stairs." The stairwell maglock releases (it is on its own feed: it stays released).
6. **Run** (`ch1_first_sighting`). Stepping back into the corridor: it stands at the far west end
   under the red lamp; the tubes die one by one toward her. "It heard the lights come on. Run for
   the stairwell." A real chase, no mercy. Opening the stairwell door ends the chapter: "End of
   Chapter 1. Toby's tapes are in the archive below."

### Chapter 2 — The Archive (as built: `src/story/chapters.ts`, level `tools/levels/gen-ch2.mjs`)

Goal: find the three red-leader reels, learn the vault code, take the lift down.

1. `ch2_intro`: the stair door bangs shut behind her. MARA: "Toby's archive. He used to send me
   copies of the good ones." The Listener roams the stacks from the start.
2. Archivist's office: green logbook N08 (says where the reels are and the order to play them),
   tape T06 (Ansel: "play them out of order and it's only noise").
3. Reels: T07 Lasko's (top shelf by the booth door), T08 Okonjo's (cold store), T09 the Chief's
   (west stacks, by the toppled shelving, Gideon's torch and clipboard).
4. **Set-piece `ch2_next_aisle`**: the first time she walks the east stacks, it walks the next
   aisle beside her, visible through the gaps; this first visit it will not open a cabinet.
5. Reel reader (listening booth): thread a reel on each deck. In the logbook's order the three
   reels play loud: oh-nine, eleven, eighty-seven (and it hears the speakers). Wrong order: a
   burst of noise, the reels come off, and it comes.
6. Vault keypad 091187. The vault is soundproofed (noises inside never reach it with the door
   shut): Toby's bedroll and tins, N10 (Ansel's diary page), N11 (requisition), the lift key.
7. Service lift (needs the key): chapter end.

### Chapter 3 — Staff Quarters (as built: `src/story/Chapter3.ts`, level `tools/levels/gen-ch3.mjs`)

Goal: Toby's room and his real tape; drain the flooded sublevel; through the cable tunnel.

1. Mess (T10 in the kitchen, postcard N13 on the noticeboard, a wall radio that can be switched
   on to draw it away for 30 s), bunk room (T11: "it goes to the loudest thing").
2. **Set-piece `ch3_brother_door`**: at Toby's locked door, his voice behind it: "Mara? Mara, it's
   stuck. Open it." Try the handle and it was never in there: it comes up the corridor from the
   mess (this once it will not open a locker). Leave it 20 s and it says "...ask me again."
3. Locker room: Toby's locker, keypad 2608 (her birthday, from the postcard): key B-9 and his
   rules N14.
4. Toby's room: notes over every wall, Dvorak's farewell N17 under the door, T13 on the desk.
   T13 plays in full; afterwards it heard, and comes.
5. Pump room (water to the knee: every step carries twice as far): diagram N16, tape T12, four
   valve wheels whose number plates are wrong. Follow the pipes: OUTFLOW, SUMP, PRIME, then
   INTAKE (plates 3, 1, 4, 2). A wrong wheel bangs the pipes and resets them all. The pumps run
   for 40 s (loud) while the water drops; the tunnel bulkhead opens.
6. **Set-piece `ch3_tunnel_chase`**: through the bulkhead, it rises out of the water behind her.
   Two doors in the tunnel can be slammed on it. The far bulkhead ends the chapter.

### Chapter 4 — The Transmitter Hall (as built: `src/story/Chapter4.ts`, level `tools/levels/gen-ch4.mjs`)

Goal: tune the three consoles, open the cage, choose.

1. The hall: rows of transmitter cabinets, a dead catwalk, Renn's desk (T14, N18, a microphone,
   a photograph), Okonjo's chart N19 at the LOW console, T15 at the MID console, two radios.
2. Each console opens a scope: turn the dial until the ghost trace sits inside the line, and hold
   it for 3 s. Each lock is loud: it comes to that console.
3. **Set-piece `ch4_all_tapes`** (on the third lock): every voice at once; the lights sag with the
   signal (a dimming pulse, not a white strobe); in one pulse it is an arm's length away, in the
   next it is gone. The cage interlocks let go.
4. In the cage: it comes and stands at the cage door, listening, and does not come in. The master
   reel turns by itself; T16 plays. N20 on the console.

### Ending — the choice

Two physical actions on the console; no menu.

- Insert Toby's tape (T13) into the feed deck and press TRANSMIT → Ending A.
- Lift the master reel off its spindle and pull the tape out → Ending B.

**Ending A — Broadcast.** Toby's tape plays into the signal. The nine voices
stop mimicking and, one at a time, say their own names. The Listener walks
past Mara to the mast door, stands in the snow under the antenna, and the
carrier tone climbs out of hearing. He folds like an empty coat.
Epilogue (first person): dawn, Mara's car, the radio on. Between stations, for
a second, Toby's voice: "That's all it gets." Then, on another station, a
stranger saying it too. Mara turns the radio off. She does not ask anything.
Card: THE SIGNAL WENT OUT ON 19 FEBRUARY 1994.

**Ending B — Silence.** Mara pulls the tape through her hands until the reel
is bare. Each voice cuts off mid-word. The lights go out wing by wing. The
Listener stops in the dark and, for the first time, makes no sound at all.
Epilogue (first person): black, the wind-up flashlight fading. Mara sits
against the console. She winds the light once, then lets it go out.
MARA (her only full-volume line): "I'm here to listen."
Nothing answers. Card: HALDEN RIDGE HAS BEEN SILENT SINCE.

Credits. Chapter select unlocks.

## 7. Tapes (16)

All voices are text-to-speech PLACEHOLDERS, tagged `placeholder: true` in
`data/tapes.json`, processed with wow/flutter, hiss and band-limiting. Each is
under 40 seconds at reading pace (max 95 words). [R] = required for progress.

**T01 — "Generator Log"** [R] · Fairweather · 21 Nov 1987 · Prologue, shed bench
> Generator log, Fairweather. Topped the tank. There's forty litres left in the
> can, and I've put the can in my office, because somebody keeps moving things
> at night. Chief says nobody's been in the shed. Then who wound the clock?
> One more thing. I heard myself on the intercom this morning, asking for the
> long spanner. I hadn't asked yet.

**T02 — "First Intercept"** · Lasko · 28 Oct 1987 · Ch1, reception desk
> Night log. Lasko. Twenty-eighth of October, ten past two. There's a carrier
> on five-one-seven-zero. That band has been dead for twenty years. And
> there's a voice under it. It's repeating what I say in this room. Word for
> word. In my voice. I'm logging it as an echo. It isn't an echo.

**T03 — "Unlabelled (recorded tonight)"** [R] · Mara's voice / a man · Ch1, Chief's office
> (hiss) Hello? Is somebody on this floor?
> (a man, flat) Somebody is.

It is the line Mara called out when she came in. The thing heard her and
kept it: now it has her voice too.

**T04 — "The Chief's Memo"** [R] · Renn · 3 Nov 1987 · Ch1, switchboard room
> Renn. Third of November. I've locked my office. The code is the day this
> station went on air. It's on the brass plaque in reception, if anyone
> forgets. Nobody reports the signal to the Authority. Last night it spoke to
> me in my wife's voice. Ellen's been dead since March. I need to hear it
> again.

**T05 — "It Calls People"** · Okonjo · 9 Nov 1987 · Ch1, open office
> Okonjo. Ninth of November. It doesn't just copy us any more. It answers.
> Last night Gideon heard Ilse calling him from the east corridor. Ilse was
> asleep in the bunk room. Gideon went to see what she wanted. We have not
> found him. If you hear someone you know calling you in the dark, do not
> answer.

**T06 — "Out of Sequence"** · Ansel · 12 Nov 1987 · Ch2, archivist's desk
> Ansel, archive. For whoever files after me: the Chief has me pulling the
> answer-day recordings out of sequence. Three reels, red leader. I've logged
> them in the green book on my desk in the order they were cut, because the
> labels won't tell you. Play them out of order and it's only noise. And walk
> softly down here. I don't know why I'm saying that. The shelves ring.

**T07 — "Red Leader, Lasko's Reel"** [R] · Renn / the Voice · 9 Nov 1987 · Ch2, listening booth
> RENN: Session one. State the day.
> VOICE (Renn's voice, early): State the day.
> VOICE: Oh-nine.
> RENN (whisper): I didn't tell it that.

**T08 — "Red Leader, Okonjo's Reel"** [R] · Renn / the Voice · 9 Nov 1987 · Ch2, cold store
> RENN: Month.
> VOICE: Month. ... Eleven.
> ELLEN?: Aldous. It's me. It's Ellen.
> RENN: Ellen?
> ELLEN?: It's so cold here, Aldous. Ask me again.
> RENN: Stop the tape. Stop the tape.

**T09 — "Red Leader, the Chief's Reel"** [R] · Marchetti / the Voice · 9 Nov 1987 · Ch2, shelving maze
> MARCHETTI: Chief, that's enough. Ellen died in March, Aldous. That isn't her.
> VOICE: That isn't her. Year.
> VOICE: Eighty-seven. Eighty-seven. Eighty-seven.
> MARCHETTI: It isn't answering us. It's reading us. Chief? Chief, switch it off.

**T10 — "Kitchen Inventory"** · Castellanos · 1 Dec 1987 · Ch3, kitchen
> Castellanos, kitchen inventory, not that anyone's eating. Gideon's been gone
> eight days. The Chief says he walked down to the valley. His boots are still
> by the door. Last night I heard Gideon in the corridor, asking what's for
> supper. I had my hand on the latch. Toby stopped me. He'd written on his
> palm: don't answer. That boy hasn't said a word aloud in over a week.

**T11 — "What Works"** · Dvorak · 2 Dec 1987 · Ch3, bunk room
> Dvorak. Here's what works. It can't see. I stood a metre from it in the mess
> with my hand over my mouth, and it walked straight past me to the wireless
> Noreen left on. It goes to the loudest thing. So leave a radio on in a room
> you're not in. Throw a mug. Then walk. Don't run, running is loud. I'm going
> for the road tonight. I've switched on every set in the east wing.

**T12 — "Drown the Cable"** · Marchetti · 6 Dec 1987 · Ch3, pump room
> Marchetti. I've flooded the sublevel. The transmitter feed runs through the
> cable trench, and I thought: drown the cable, kill the voice. It didn't. It
> only made the place loud. If anyone needs to drain it, the diagram is on the
> pump room wall. Follow the pipe, not the numbers on the wheels. Gideon hung
> those wrong years ago. The Chief doesn't sleep now. I don't think he's the
> Chief.

**T13 — "For Mara"** [R] · Toby · 19 Dec 1987 · Ch3, Toby's room
> Mara. It's Toby. The real one. I haven't spoken since the road closed, and
> my voice sounds strange. So you know what happened. In October a voice came
> in on a dead frequency. It copied anything we said near a microphone. Then
> it started answering. It answered the Chief in his wife's voice. Ellen. She
> died in March. He sat at the receiver every night, asking it to be her. He
> stopped eating. He stopped sleeping. Then he taped his eyes shut. He said he
> could hear her better in the dark. When he came out of the hall on the
> twentieth, he'd blinded himself. He doesn't need eyes now. It's in him. It
> walks around in him. Everyone who answers it, it keeps. Their voice, not
> them. That's what it calls you with. It only has what we give it. Every
> word. So I stopped talking. But it's been using your name, in my voice, so
> that I'd answer. So I'm answering. On my terms. If you came here, don't ask
> it anything. Not if it sounds like me. Not if it sounds like Mum. I love
> you. That's all it gets.

**T14 — "Ask Me Again"** · Renn · 11 Dec 1987 · Ch4, hall catwalk
> Renn. Eleventh of December. They think I keep it on for the science. Ellen
> died in March. In November something said my name in my own voice. If it
> knows what I will say, it knows what comes after. So I asked it where she
> is. It answered in her voice. It said, ask me again. So I do. Every night.
> I've taped my eyes. I hear her better in the dark. It needs more voices to
> get hers right. It told me so.

**T15 — "Last Notes"** · Okonjo · 15 Dec 1987 · Ch4, mid console
> Okonjo. Last notes. It isn't a broadcast. There's no transmitter out there.
> The carrier comes from in here, from whoever talks to it most. The Chief
> hums it now, in his chest. The three consoles hold it in tune: low, mid,
> high. Match them and it gathers at the main desk, whole. I don't know if
> that's mercy. The master reel has every voice it took. All nine of us will
> be on it soon.

**T16 — "Master Reel"** [R] · the Voice (nine voices, layered) · undated · Ch4, main console
> VOICE: Mara. Mara Voss. Sound archivist.
> VOICE: You'll say, "I'm here to listen."
> VOICE (Toby's voice, alone): No, you're not. You're here to ask.
> VOICE (all): Ask.

## 8. Notes (20)

**N01 — Work Order** · Prologue, car glovebox
> NATIONAL BROADCAST STANDARDS AUTHORITY. Contract 94/0117. Contractor: M. Voss.
> Site: Halden Ridge Monitoring Station (decommissioned). Task: recover and
> catalogue magnetic tape holdings, est. 400 reels. Site has no power. Do not
> operate station equipment. — R. Pell, Records.
> (Handwritten below) *Miss Voss — I know why you bid for this one. Be quick. — RP*

**N02 — Seal Notice** · Prologue, gate
> SEALED BY ORDER, 11 JANUARY 1988. Unsafe structure. Nine persons unaccounted
> for following severe weather. No entry without written authority.

**N03 — Visitor Log** · Ch1, reception
> Last entries: 19 Oct, fuel delivery. 22 Oct, Mrs E. Renn's effects collected
> (signed A. Renn). After that the column is blank, except one line with no
> date, in pencil: *who is this*

**N04 — Staff Roster, Winter 1987** · Ch1, open office
> Renn A., Chief. Marchetti I., Sr Engineer. Okonjo H., Analyst. Lasko P.,
> Nights. Ansel R., Archive. Fairweather G., Maintenance. Castellanos N.,
> Stores. Dvorak S., Relief. Voss T., Jr Technician.
> Eight names are struck through in different inks. Renn's is not.

**N05 — Taped Inside the Fuse Panel** · Ch1, maintenance office
> Pulled the three fuses so he can't run the receiver all night. One's in my
> drawer, one's behind the switchboard, and he took the big one off me and
> locked it in his office. Ratings matter: 5 lights, 15 locks, 30 heat. The
> stairwell lock is on the EAST feed. — G.F.

**N06 — Memo, Marchetti to Renn** · Ch1, open office
> Aldous. For the third time, in writing: this must be reported. A signal that
> anticipates speech is not a curiosity, it is a hazard. If you will not ring
> the Authority, I will. — Ilse
> (Across it, in red) *The line has been dead since Tuesday. I checked. — A.*

**N07 — Lasko's Slip** · Ch1, open office, stuck to a monitor
> Timed it with the stopwatch. 3.0 seconds early. Every time. Tried saying
> nothing for an hour. It said nothing too. Tried *thinking* a word. Nothing.
> It only gets what goes out loud.

**N08 — The Green Logbook** [required] · Ch2, archivist's desk
> ANSWER-DAY REELS (red leader), order as cut:
> 1st — on Lasko's machine, listening booth.
> 2nd — on Dr Okonjo's machine, moved to cold store.
> 3rd — the Chief's own. He has hidden it in the stacks. Row M, I think.
> Thread them left to right in that order.

**N09 — Archive Sign** · Ch2, archive door
> SILENCE IN THE STACKS. Tape is fragile. Voices carry.
> (Someone has underlined *Voices carry* until the pen tore the card.)

**N10 — Diary Page, R. Ansel** · Ch2, vault
> It read my mother's name to me today. I never said her name in this
> building. Then I remembered: I did, once, in October, on the telephone, at my
> desk. It keeps everything. I am an archivist. I know exactly what that is.

**N11 — Requisition** · Ch2, vault
> REQ. 87/311. Quarter-inch tape, 200 reels. URGENT. Reason for request:
> *continuity of observation.* Authorised: A. Renn. Countersigned: (blank)

**N12 — Stack Map** · Ch2, pinned at aisle A
> A pencil plan of the shelving, rows A to P. Thick lines mark the carpet
> runners. Note in the margin: *lino squeaks. Stay on the carpet. If you hear
> the hum get louder, stand still and breathe through your nose.*

**N13 — Postcard** · Ch3, mess noticeboard
> A seaside photograph. *Tobe — they say you can't get post up there after
> October so this is early. Don't forget my birthday this year, it's the 26th
> of August, same as every year, you clown. Use it for your locker again and
> I'll tell everyone. — M.*

**N14 — Toby's Rules** · Ch3, Toby's locker
> 1. Don't talk. 2. Don't answer anyone you can't see. 3. Don't answer anyone
> you can. 4. Write it down. 5. Walk on the sides of the stairs. 6. If it's
> close, hold your breath and count eight. 7. It is not him any more.

**N15 — Tally Board** · Ch3, kitchen
> BREAKFASTS: nine marks, then eight, seven, six… the last row is two marks.
> Under it, chalked: *Laid two places anyway.*

**N16 — On the Pump Diagram** · Ch3, pump room
> Grease-pencil arrows over the printed diagram: OUTFLOW first, then SUMP, then
> PRIME, then shut INTAKE. *Trace each pipe to its wheel with your finger.
> The number plates are wrong. — I.M.*

**N17 — Under the Door** · Ch3, Toby's room
> Toby. I'm going down the road tonight. I know you won't say goodbye so I'll
> say it for both of us. If I make it I'll send someone. If you hear me come
> back and knock, it isn't me. — Samir

**N18 — Letter, Unsent** · Ch4, hall
> Ellen. I asked again tonight. It nearly had your laugh. It needs a few more
> voices to get the top of it right, and I have a few more. Forgive me the
> arithmetic. — A.

**N19 — Okonjo's Chart** · Ch4, low console
> Three traces drawn one above another, labelled LOW, MID, HIGH. Beside each: a
> ghost trace slightly out of step. *Turn until the ghost sits inside the
> line. Hold. It will know when you do.*

**N20 — On the Main Console** · Ch4, main console
> (Toby's handwriting, on the back of a reel label)
> Whoever you are. Two ways out. Give it one true thing and let it go, or give
> it nothing, ever. Both cost. It can't take what you don't give.

## 9. Lure lines (mimicry, played from the Listener's position)

Used sparingly, at most one per 90 s, never during a chase.

- (Lasko) "Night log… night log…"
- (Castellanos) "What's for supper?"
- (Dvorak) "It isn't me."
- (Toby) "Mara?"
- (Mara, from Ch1 onward) "Hello? Is somebody on this floor?"
- (Ellen) "Ask me again."

## 10. Jump scare budget (max 5, all listed)

1. Ch1 first sighting, lights dying. 2. Ch2 hand through the shelf gap
(conditional on noise). 3. Ch3 Toby's door. 4. Ch3 rising from the water.
5. Ch4 strobe appearance.

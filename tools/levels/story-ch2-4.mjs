// Adds the Chapter 2-4 script (tapes, notes, labels, objectives, hints, signs) to src/data/story.json.
// Run once: node tools/levels/story-ch2-4.mjs   (safe to re-run: it overwrites the same keys)
import { readFileSync, writeFileSync } from 'node:fs';

const path = new URL('../../src/data/story.json', import.meta.url);
const story = JSON.parse(readFileSync(path, 'utf8'));

/** Lines at reading pace: about 2.6 words a second, plus a breath. */
const L = (speaker, text) => ({ speaker, text, seconds: Math.round((1.2 + text.split(/\s+/).length / 2.6) * 10) / 10 });

Object.assign(story.tapes, {
  T06: {
    title: 'Out of Sequence',
    placeholderVoice: true,
    lines: [
      L('ANSEL', 'Ansel, archive. Twelfth of November. For whoever files after me.'),
      L('ANSEL', "The Chief has me pulling the answer-day recordings out of sequence. Three reels, red leader."),
      L('ANSEL', "I've logged them in the green book on my desk, in the order they were cut, because the labels won't tell you."),
      L('ANSEL', "Play them out of order and it's only noise."),
      L('ANSEL', "And walk softly down here. I don't know why I'm saying that. The shelves ring."),
    ],
  },
  T07: {
    title: "Red Leader, Lasko's Reel",
    placeholderVoice: true,
    lines: [L('RENN', 'Session one. State the day.'), L('THE VOICE', 'State the day.'), L('THE VOICE', 'Oh-nine.'), L('RENN', "I didn't tell it that.")],
  },
  T08: {
    title: "Red Leader, Okonjo's Reel",
    placeholderVoice: true,
    lines: [L('RENN', 'Month.'), L('THE VOICE', 'Month. ... Eleven.'), L('THE VOICE', "Aldous. It's cold."), L('RENN', 'Stop the tape. Stop the tape.')],
  },
  T09: {
    title: "Red Leader, the Chief's Reel",
    placeholderVoice: true,
    lines: [
      L('MARCHETTI', "Chief, that's enough."),
      L('THE VOICE', "That's enough. Year."),
      L('THE VOICE', 'Eighty-seven. Eighty-seven. Eighty-seven.'),
      L('MARCHETTI', "It isn't answering us. It's reading us."),
    ],
  },
  T10: {
    title: 'Kitchen Inventory',
    placeholderVoice: true,
    lines: [
      L('CASTELLANOS', "Castellanos, kitchen inventory. Not that anyone's eating."),
      L('CASTELLANOS', "Gideon's been gone eight days. The Chief says he walked down to the valley. His boots are still by the door."),
      L('CASTELLANOS', "Last night I heard Gideon in the corridor, asking what's for supper. I had my hand on the latch."),
      L('CASTELLANOS', "Toby stopped me. He'd written on his palm: don't answer."),
      L('CASTELLANOS', "That boy hasn't said a word aloud in over a week."),
    ],
  },
  T11: {
    title: 'What Works',
    placeholderVoice: true,
    lines: [
      L('DVORAK', "Dvorak. Here's what works. It can't see."),
      L('DVORAK', 'I stood a metre from it in the mess with my hand over my mouth, and it walked straight past me to the wireless Noreen left on.'),
      L('DVORAK', "It goes to the loudest thing. So leave a radio on in a room you're not in. Then walk. Don't run. Running is loud."),
      L('DVORAK', "I'm going for the road tonight."),
    ],
  },
  T12: {
    title: 'Drown the Cable',
    placeholderVoice: true,
    lines: [
      L('MARCHETTI', "Marchetti. Sixth of December. I've flooded the sublevel."),
      L('MARCHETTI', 'The transmitter feed runs through the cable trench, and I thought: drown the cable, kill the voice. It only made the place loud.'),
      L('MARCHETTI', "If anyone needs to drain it, the diagram is on the pump room wall. Follow the pipe, not the numbers on the wheels. Gideon hung those wrong years ago."),
      L('MARCHETTI', "The Chief doesn't sleep now. I don't think he's the Chief."),
    ],
  },
  T13: {
    title: 'For Mara',
    placeholderVoice: true,
    lines: [
      L('TOBY', "Mara. It's Toby. The real one. I haven't spoken since the road closed, and my voice sounds strange."),
      L('TOBY', 'It only has what we give it. Every word. So I stopped.'),
      L('TOBY', "But it's been using your name, in my voice, so that I'd answer. So I'm answering. On my terms."),
      L('TOBY', 'It started under the mast, in the transmitter hall. The Chief kept feeding it. I wanted to hear what it would say next. We all did. That was the whole thing.'),
      L('TOBY', "If you came here, don't ask it anything. Not if it sounds like me. Not if it sounds like Mum."),
      L('TOBY', "I love you. That's all it gets."),
    ],
  },
  T14: {
    title: 'Ask Me Again',
    placeholderVoice: true,
    lines: [
      L('RENN', 'Renn. Eleventh of December. They think I keep it on for the science.'),
      L('RENN', 'Ellen died in March. In November something said my name in my own voice.'),
      L('RENN', 'If it knows what I will say, it knows what comes after. So I asked it where she is.'),
      L('RENN', 'It answered in her voice. It said, ask me again. So I do. Every night.'),
      L('RENN', 'It needs more voices to get hers right. It told me so.'),
    ],
  },
  T15: {
    title: 'Last Notes',
    placeholderVoice: true,
    lines: [
      L('OKONJO', "Okonjo. Last notes. It isn't a broadcast. There's no transmitter out there."),
      L('OKONJO', 'The carrier comes from in here, from whoever talks to it most. The Chief hums it now, in his chest.'),
      L('OKONJO', 'The three consoles hold it in tune: low, mid, high. Match them and it gathers at the main desk, whole.'),
      L('OKONJO', 'The master reel has every voice it took. All nine of us will be on it soon.'),
    ],
  },
  T16: {
    title: 'Master Reel',
    placeholderVoice: true,
    lines: [
      L('THE VOICE', 'Mara. Mara Voss. Sound archivist.'),
      L('THE VOICE', "You'll say: I'm here to listen."),
      L('TOBY?', "No, you're not. You're here to ask."),
      L('THE VOICES', 'Ask.'),
    ],
  },
});

const notebook = (ink = '#1b2547', font = 'Ink Free') => ({ style: 'notebook', size: [640, 900], ink, font });
const slip = (paper, font, ink = '#202020', size = [560, 560]) => ({ style: 'slip', size, ink, font, paper });
Object.assign(story.notes, {
  N08: {
    title: 'The Green Logbook',
    body: "ANSWER-DAY REELS (red leader)\nOrder as cut, 9/11:\n\n1st: Lasko's. Shelved with the booth copies, east stacks, top shelf by the booth door.\n2nd: Dr Okonjo's. Moved to the cold store.\n3rd: the Chief's own. He keeps it on him.\n\nThread them on the booth reader LEFT TO RIGHT in that order. Out of order it is only noise.  R.A. 12/11\n\n23/11. Gideon took the Chief's reel to burn it. He went into the west stacks and did not come out.",
    page: notebook('#1d3a24'),
  },
  N10: {
    title: 'Diary Page, R. Ansel',
    body: 'It read my mother\'s name to me today. I never said her name in this building.\n\nThen I remembered: I did, once, in October, on the telephone, at my desk.\n\nIt keeps everything. I am an archivist. I know exactly what that is.',
    page: notebook('#2a2a3a', 'Segoe Print'),
  },
  N11: {
    title: 'Requisition',
    body: 'REQ. 87/311\nQuarter-inch tape, 200 reels.\nURGENT.\n\nReason for request:\ncontinuity of observation.\n\nAuthorised: A. Renn\nCountersigned: ______',
    page: slip('#d8d2c0', 'Courier New', '#222222', [560, 700]),
  },
  N13: {
    title: 'Postcard',
    body: "Tobe. They say you can't get post up there after October so this is early.\n\nDon't forget my birthday this year. It's the 26th of August, same as every year, you clown.\n\nAnd if you use it for your locker code again I'll tell everyone.\n\nM. x",
    page: slip('#e6dfcc', 'Segoe Print', '#1f2f6a', [700, 480]),
  },
  N14: {
    title: "Toby's Rules",
    body: "1. Don't talk.\n2. Don't answer anyone you can't see.\n3. Don't answer anyone you can.\n4. Write it down.\n5. Walk on the sides of the stairs.\n6. If it's close, hold your breath and count eight.\n7. It is not him any more.",
    page: notebook('#1b2547'),
  },
  N16: {
    title: 'Pump Room Diagram',
    body: "A printed diagram of the drain pumps. Four pipes run from four valve wheels to OUTFLOW, SUMP, PRIME and INTAKE. Grease pencil over it:\n\nOUTFLOW first, then SUMP, then PRIME, then shut INTAKE.\nTrace each pipe to its wheel with your finger. The number plates are wrong.\n\nI.M.",
    page: { style: 'diagram', size: [1024, 720], plates: [2, 3, 1, 4], labels: ['OUTFLOW', 'SUMP', 'PRIME', 'INTAKE'], route: [3, 0, 1, 2] },
  },
  N17: {
    title: 'Under the Door',
    body: "Toby. I'm going down the road tonight. I know you won't say goodbye so I'll say it for both of us.\n\nIf I make it I'll send someone. If you hear me come back and knock, it isn't me.\n\nSamir",
    page: slip('#d9d0b0', 'Ink Free', '#202020', [600, 640]),
  },
  N18: {
    title: 'Letter, Unsent',
    body: 'Ellen.\n\nI asked again tonight. It nearly had your laugh. It needs a few more voices to get the top of it right, and I have a few more.\n\nForgive me the arithmetic.\n\nA.',
    page: slip('#e2dbc6', 'Segoe Script', '#1d1d3a', [640, 760]),
  },
  N19: {
    title: "Okonjo's Chart",
    body: "Three traces, one above another: LOW, MID, HIGH. Beside each, a ghost trace slightly out of step.\n\nTurn the dial until the ghost sits inside the line. Hold it there.\n\nIt will know when you do.\n\nH.O.",
    page: notebook('#3a1d1d', 'Segoe Print'),
  },
  N20: {
    title: 'On the Main Console',
    body: "Whoever you are. Two ways out.\n\nGive it one true thing and let it go. Or give it nothing, ever.\n\nBoth cost. It can't take what you don't give.\n\nT.",
    page: slip('#cdbf9c', 'Ink Free', '#1b2547', [560, 560]),
  },
});

Object.assign(story.labels, {
  tape_T06: { reel: '41', date: '12/11/87', subject: 'Archive note  R. Ansel', mark: '' },
  tape_T07: { reel: 'A-1', date: '9/11/87', subject: 'Session 1  (Lasko desk)', mark: 'RED LEADER' },
  tape_T08: { reel: 'A-2', date: '9/11/87', subject: 'Session 1 cont. (Okonjo)', mark: 'RED LEADER' },
  tape_T09: { reel: 'A-3', date: '9/11/87', subject: 'Chief  DO NOT COPY', mark: 'RED LEADER' },
  tape_T10: { reel: '7', date: '1/12/87', subject: 'Kitchen stores  N.C.', mark: '' },
  tape_T11: { reel: '', date: '2/12/87', subject: 'S.D.  what works', mark: '' },
  tape_T12: { reel: '19', date: '6/12/87', subject: 'Sublevel  I. Marchetti', mark: '' },
  tape_T13: { reel: '', date: '19/12/87', subject: 'MARA', mark: '' },
  tape_T14: { reel: '88', date: '11/12/87', subject: 'A.R. private', mark: '' },
  tape_T15: { reel: '90', date: '15/12/87', subject: 'Okonjo  last notes', mark: '' },
  key_lift: { text: 'LIFT', sub: 'service' },
  key_toby: { text: 'B-9', sub: 'T. Voss' },
});

Object.assign(story.objectives, {
  ch2Search: "Search the archive for Toby's tapes",
  ch2Reels: 'Find the three red-leader reels from the logbook',
  ch2Reader: "Thread the reels on the reader in the listening booth, in the logbook's order",
  ch2Vault: 'Open the vault. The reels said the code',
  ch2Key: 'Take the lift key from the vault',
  ch2Lift: 'Take the service lift down to the staff quarters',
  ch3Room: "Find Toby's room in the staff quarters",
  ch3Key: "Toby's door is locked. Find his key",
  ch3Search: "Search Toby's room",
  ch3Drain: 'It heard the tape. Drain the cable tunnel: the pump room is at the end of the sublevel',
  ch3Draining: 'The water is going down. Keep out of its way',
  ch3Tunnel: 'Go through the cable tunnel to the transmitter hall',
  ch4Tune: 'Tune the three consoles to open the cage',
  ch4Main: 'The cage is open. Go to the main console',
  ch4Choose: "Toby's tape, or the master reel",
});

Object.assign(story.hints, {
  ch2Search: "The archivist's office is the first door on the left. Ansel kept a logbook.",
  ch2Reels: 'The logbook says where the reels are: by the booth door, in the cold store, and in the west stacks where Gideon went.',
  ch2Reader: "The reader is in the listening booth on the north side of the stacks. Lasko's reel first, then Okonjo's, then the Chief's.",
  ch2Vault: 'Oh-nine, eleven, eighty-seven. The vault keypad is beside its door on the east wall of the stacks.',
  ch2Lift: 'The service lift is through the archway in the south-east corner of the stacks.',
  ch3Room: 'The bunk corridor runs north from the mess. Toby had the room at the end.',
  ch3Key: "His locker is in the locker room by the showers. The postcard on the mess noticeboard knows the code.",
  ch3Drain: "Marchetti's diagram is on the pump room wall. Follow each pipe to its wheel: outflow, sump, prime, then intake. The number plates are wrong.",
  ch3Tunnel: 'The bulkhead at the far end of the tunnel opens on the transmitter hall.',
  ch4Tune: 'At each console, turn the dial until the ghost trace sits inside the line, and hold it. A radio on the far side of the hall will draw it away.',
  ch4Main: 'The main console is inside the cage, up on the dais.',
});

story.dressing.signs = {
  ...story.dressing.signs,
  sign_archive: ['ARCHIVE  B1', 'SILENCE PLEASE'],
  sign_archivist: ['ARCHIVIST', 'R. ANSEL'],
  sign_booth: ['LISTENING BOOTH'],
  sign_cold: ['COLD STORE', '4 °C  KEEP CLOSED'],
  sign_vault: ['VAULT', 'NO UNACCOMPANIED ACCESS'],
  sign_lift: ['SERVICE LIFT', 'STAFF QUARTERS  ↓'],
  sign_silence: ['SILENCE IN THE STACKS', 'TAPE IS FRAGILE. VOICES CARRY.'],
  sign_mess: ['MESS'],
  sign_kitchen: ['KITCHEN'],
  sign_bunks: ['BUNK ROOM', 'NIGHT SHIFT SLEEPING'],
  sign_lockers2: ['LOCKERS', 'SHOWERS'],
  sign_toby: ['B-9', 'T. VOSS'],
  sign_pump: ['PUMP ROOM', 'SUBLEVEL DRAINAGE'],
  sign_trench: ['CABLE TRENCH', 'TRANSMITTER HALL  →'],
  sign_hall: ['TRANSMITTER HALL', 'DANGER  HIGH VOLTAGE'],
  sign_low: ['CONSOLE 1', 'LOW BAND'],
  sign_mid: ['CONSOLE 2', 'MID BAND'],
  sign_high: ['CONSOLE 3', 'HIGH BAND'],
  sign_main: ['MAIN BROADCAST', 'AUTHORISED: A. RENN'],
  sign_mast: ['MAST ACCESS', 'NO ENTRY IN HIGH WIND'],
  plate_1: ['1'],
  plate_2: ['2'],
  plate_3: ['3'],
  plate_4: ['4'],
};
story.dressing.decals = {
  ...story.dressing.decals,
  wall_dontplay: { text: "DON'T PLAY\nTHEM LOUD", font: 'Ink Free', size: 110, w: 900, h: 450 },
  wall_safe: { text: "SAFE IN HERE\nIT CAN'T HEAR\n— T.", font: 'Ink Free', size: 92, w: 900, h: 450 },
  wall_count: { text: 'HOLD YOUR BREATH\nCOUNT EIGHT', font: 'Ink Free', size: 92, w: 900, h: 400 },
  wall_notme: { text: "IT ISN'T ME", font: 'Segoe Print', size: 120, w: 900, h: 300 },
  wall_onetrue: { text: 'ONE TRUE THING\nOR NOTHING', font: 'Ink Free', size: 100, w: 900, h: 420 },
  wall_ask: { text: 'ASK ME AGAIN\nASK ME AGAIN\nASK ME AGAIN', font: 'Segoe Script', size: 80, w: 900, h: 420, color: '#3a0d0d' },
  sten_outflow: { text: 'OUTFLOW', stencil: true, w: 900, h: 220 },
  sten_sump: { text: 'SUMP', stencil: true, w: 900, h: 220 },
  sten_prime: { text: 'PRIME', stencil: true, w: 900, h: 220 },
  sten_intake: { text: 'INTAKE', stencil: true, w: 900, h: 220 },
};

writeFileSync(path, JSON.stringify(story, null, 2) + '\n');
console.log('story.json: tapes', Object.keys(story.tapes).length, 'notes', Object.keys(story.notes).length, 'labels', Object.keys(story.labels).length);

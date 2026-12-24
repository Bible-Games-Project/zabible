/**
 * Balaam's Donkey: the characters the donkey can think of and the questions it answers, shared by
 * the phones and the room server (no DOM here). Names and question texts are i18n
 * (`t.party.donkeyPeople`, `t.party.donkeyQuestions`, same order as here).
 */

/** The characters, by id (the order of `t.party.donkeyPeople`). */
export const DONKEY_PEOPLE = [
  "adam", "eve", "cain", "abel", "noah", "abraham", "sarah", "isaac", "rebekah", "jacob", "esau", "rachel", "joseph",
  "moses", "aaron", "miriam", "pharaoh", "joshua", "rahab", "deborah", "gideon", "samson", "delilah", "ruth", "naomi",
  "hannah", "samuel", "saul", "david", "goliath", "solomon", "elijah", "elisha", "jezebel", "jonah", "daniel", "esther",
  "job", "nebuchadnezzar", "balaam", "mary", "josephNT", "johnBaptist", "peter", "johnApostle", "judas", "thomas",
  "matthew", "maryMagdalene", "martha", "lazarus", "zacchaeus", "pilate", "paul",
] as const;

/**
 * The questions (the order of `t.party.donkeyQuestions`): who the answer is "yes" for, and who it
 * is "sort of" for (borderline cases, so the donkey never tells a lie). Everybody else is "no".
 */
const QUESTIONS: [yes: string, maybe?: string][] = [
  // 0 a woman
  ["eve sarah rebekah rachel miriam rahab deborah delilah ruth naomi hannah jezebel esther mary maryMagdalene martha"],
  // 1 lived in the time of Jesus
  ["mary josephNT johnBaptist peter johnApostle judas thomas matthew maryMagdalene martha lazarus zacchaeus pilate paul"],
  // 2 met Jesus in person (Paul on the road to Damascus, Moses and Elijah at the Transfiguration)
  ["mary josephNT johnBaptist peter johnApostle judas thomas matthew maryMagdalene martha lazarus zacchaeus pilate", "paul moses elijah"],
  // 3 a king or a queen
  ["pharaoh saul david solomon jezebel esther nebuchadnezzar"],
  // 4 a prophet
  ["moses miriam deborah samuel elijah elisha jonah daniel balaam johnBaptist", "abraham aaron david"],
  // 5 one of the twelve apostles
  ["peter johnApostle judas thomas matthew", "paul"],
  // 6 a book of the Bible with their name ("Song of Solomon" only in some languages)
  ["joshua ruth samuel esther job jonah daniel matthew johnApostle peter", "solomon"],
  // 7 wrote part of the Bible
  ["moses joshua david solomon daniel matthew johnApostle peter paul", "samuel jonah"],
  // 8 did miracles (the twelve were sent to heal, Matthew 10)
  ["moses aaron joshua elijah elisha peter johnApostle paul", "samson thomas matthew judas"],
  // 9 lived before the Flood
  ["adam eve cain abel noah"],
  // 10 in the book of Genesis (a pharaoh is, but not Moses' one)
  ["adam eve cain abel noah abraham sarah isaac rebekah jacob esau rachel joseph", "pharaoh"],
  // 11 was in Egypt
  ["abraham sarah jacob joseph moses aaron miriam pharaoh joshua mary josephNT"],
  // 12 looked after sheep
  ["abel rachel jacob joseph moses david", "abraham isaac"],
  // 13 fought in battles
  ["joshua gideon samson saul david goliath nebuchadnezzar", "deborah abraham pharaoh moses"],
  // 14 one of the bad guys
  ["cain pharaoh delilah goliath jezebel judas", "saul nebuchadnezzar balaam pilate paul"],
  // 15 had or explained famous dreams
  ["jacob joseph daniel nebuchadnezzar solomon josephNT", "pharaoh gideon"],
  // 16 got a new name
  ["abraham sarah jacob joseph joshua gideon daniel peter paul", "esther naomi solomon matthew"],
  // 17 was in prison
  ["joseph samson johnBaptist peter johnApostle paul", "thomas matthew"],
  // 18 the Bible mentions their children
  [
    "adam eve cain noah abraham sarah isaac rebekah jacob esau rachel joseph moses aaron pharaoh rahab gideon ruth naomi hannah samuel saul david solomon jezebel job mary josephNT",
    "nebuchadnezzar deborah",
  ],
  // 19 lived more than 100 years
  ["adam noah abraham sarah isaac jacob joseph moses aaron miriam joshua job", "eve cain rebekah esau"],
  // 20 an angel spoke to them
  ["abraham jacob moses gideon balaam elijah daniel mary josephNT peter johnApostle paul maryMagdalene", "sarah joshua david"],
  // 21 a foreigner, not from Israel
  ["pharaoh rahab ruth goliath jezebel nebuchadnezzar balaam pilate job", "delilah esau"],
  // 22 very rich
  ["abraham isaac jacob esau joseph job david solomon pharaoh nebuchadnezzar zacchaeus", "esther jezebel saul matthew"],
  // 23 died a violent death (Peter and Paul: tradition, not the Bible)
  ["abel samson saul goliath jezebel judas johnBaptist balaam", "pharaoh peter paul"],
  // 24 thrown into a pit, a den or the sea
  ["joseph daniel jonah", "moses"],
  // 25 an important animal in their story
  ["eve noah samson david elijah daniel jonah balaam paul", "adam abraham moses aaron peter"],
  // 26 lived in a palace
  ["pharaoh saul david solomon jezebel esther nebuchadnezzar pilate", "moses joseph daniel"],
  // 27 sang or played music
  ["moses miriam deborah david solomon paul", "hannah mary"],
  // 28 extraordinarily strong, or a giant
  ["samson goliath"],
  // 29 a fisherman
  ["peter johnApostle"],
  // 30 lived in the time of Israel's kings
  ["samuel saul david goliath solomon elijah elisha jezebel jonah", "daniel nebuchadnezzar"],
  // 31 lived in the desert for a while
  ["moses aaron miriam joshua elijah johnBaptist", "david paul"],
  // 32 a judge of Israel
  ["deborah gideon samson samuel", "moses"],
];

export const DONKEY_QUESTION_COUNT = QUESTIONS.length;

/** The donkey's answers. */
export const NO = 0;
export const YES = 1;
export const MAYBE = 2;

/** ANSWERS[question][person]. */
const ANSWERS: number[][] = QUESTIONS.map(([yes, maybe], q) => {
  const row: number[] = DONKEY_PEOPLE.map(() => NO);
  const put = (list: string | undefined, a: number) => {
    for (const id of (list ?? "").split(" ").filter(Boolean)) {
      const i = (DONKEY_PEOPLE as readonly string[]).indexOf(id);
      if (i < 0) throw new Error(`donkey question ${q}: unknown ${id}`);
      row[i] = a;
    }
  };
  put(yes, YES);
  put(maybe, MAYBE);
  return row;
});

export const donkeyAnswer = (question: number, person: number) => ANSWERS[question]?.[person] ?? NO;

/** The person fits every answer given so far ([question, answer]). */
export const donkeyFits = (person: number, asked: [number, number][]) => asked.every(([q, a]) => donkeyAnswer(q, person) === a);

/** Everybody who still fits the answers. */
export const donkeyCandidates = (asked: [number, number][]) => DONKEY_PEOPLE.map((_, i) => i).filter((i) => donkeyFits(i, asked));

/** How well a question splits the candidates: how many it rules out in the worst case (0 = useless). */
export function donkeySplit(question: number, candidates: number[]) {
  const counts = [0, 0, 0];
  for (const i of candidates) counts[donkeyAnswer(question, i)]++;
  return candidates.length - Math.max(...counts);
}

// ---- Rules

export const DONKEY_ROUND_STEPS = [1, 2, 3, 5];
export const DONKEY_DEFAULT_ROUNDS = 3;
/** Questions in a round, at most. */
export const DONKEY_MAX_QUESTIONS = 12;
/** Seconds the player whose turn it is has to pick a question, and how many they choose from. */
export const ASK_SECONDS = 15;
export const DONKEY_OFFER = 4;
/** Seconds for everybody who hasn't guessed, after the last question. */
export const LAST_GUESS_SECONDS = 20;
/** Points: a right guess, plus this much for every question still to go; a wrong guess loses some. */
export const DONKEY_GUESS_POINTS = 100;
export const DONKEY_EARLY_POINTS = 25;
export const DONKEY_WRONG_POINTS = 50;

/** What a right guess is worth after `asked` questions. */
export const donkeyPoints = (asked: number) => DONKEY_GUESS_POINTS + DONKEY_EARLY_POINTS * Math.max(0, DONKEY_MAX_QUESTIONS - asked);

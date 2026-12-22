import { createContext, type ComponentChildren } from "preact";
import { useContext } from "preact/hooks";

export type Language = "en" | "de";
export const LANGUAGES: Language[] = ["en", "de"];
/** Language names are always shown in their own language. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", de: "Deutsch" };

/** Every text of the screens. English is the reference; German must define the same keys. */
const en = {
  appTitle: "Birthday Quiz",
  hostEditor: "Host editor",
  help: "Help",
  presenterScreen: "Presenter Screen",
  playerView: "Player View",
  loading: "Loading…",
  requestFailed: (status: number) => `Request failed (${status})`,
  team: " · Team",

  // Host editor
  allQuizzes: "← All Quizzes",
  quizTitle: "Quiz title",
  saveTitle: "Save title",
  language: "Language",
  saveLanguage: "Save language",
  adHocLabel: "Ad Hoc Questions (true/false, read aloud by you during the Game)",
  saveAdHocCount: "Save Ad Hoc count",
  runIt: "Run it",
  startGame: "Start Game",
  addQuestionFirst: "Add at least one Question first.",
  startHint: "Starting a Game copies the Quiz. Later edits do not change a running Game.",
  questionsHeading: (n: number) => `Questions (${n})`,
  newQuestion: "New Question",
  addQuestion: "Add Question",
  saveQuestion: "Save Question",

  hostPassword: "Host password",
  password: "Password",
  open: "Open",

  yourQuizzes: "Your Quizzes",
  noQuizYet: "No Quiz yet. Create your first one below.",
  createQuizHeading: "Create a Quiz",
  passwordHint: "You need this password to edit the Quiz and to open the Presenter Screen.",
  createQuiz: "Create Quiz",

  questionType: "Question type",
  multipleChoice: "Multiple choice",
  trueFalse: "True/false",
  questionText: "Question text",
  correctAnswer: "Correct answer",
  isCorrect: (label: string) => `${label} is correct`,
  trueLabel: "True",
  falseLabel: "False",
  answerOptions: "Answer options (select the correct one)",
  optionIsCorrect: (n: number) => `Option ${n} is correct`,
  option: (n: number) => `Option ${n}`,
  removeOption: (n: number) => `Remove option ${n}`,
  addOption: "Add option",
  timeLimitSeconds: "Time limit (seconds)",
  cancel: "Cancel",

  pictures: "Pictures",
  picturesHint: (max: number) =>
    `Up to ${max} Pictures. The Presenter Screen arranges them around the question by itself, like prints in a photo book.`,
  picturesAfterSave: "You can add Pictures once the Question is saved.",
  addPictures: "Add Pictures",
  pictureAlt: (n: number) => `Picture ${n} of this Question`,
  removePicture: (n: number) => `Remove Picture ${n}`,
  tooManyPictures: (max: number) => `A Question can have at most ${max} Pictures`,
  uploadingPictures: "Uploading…",
  presenterPreview: "Preview of the Presenter Screen",
  correctMarker: "(correct)",
  timeLimit: (n: number) => `Time limit: ${n} s`,
  edit: "Edit",
  moveUp: "Move up",
  moveDown: "Move down",
  delete: "Delete",
  confirmDeleteQuestion: "Delete this Question?",

  aliases: "Aliases",
  aliasesHint: "Funny names for your guests. Players get these first; when they run out, random built-in names are used.",
  aliasCount: (have: number, expected: number) => `${have} of ${expected} Aliases authored`,
  aliasMissing: (n: number) => ` (${n} more needed; the rest get built-in names)`,
  aliasEnough: " (enough for everyone)",
  expectedPlayers: "Expected Players",
  saveExpected: "Save expected Players",
  deleteAlias: (name: string) => `Delete Alias ${name}`,
  aliasName: "Alias name",
  aliasIcon: "Alias icon",
  pickIcon: "Pick an icon",
  useIcon: (icon: string) => `Use icon ${icon}`,
  addAlias: "Add Alias",

  // Presenter Screen
  startFromHostBefore: "Start a Game from the ",
  startFromHostAfter: " to show it here.",
  nextLabel: {
    lobby: "Show first Question",
    question: "Close answers",
    closed: "Reveal answer",
    revealed: "Show Leaderboard",
    leaderboard: "Next Question",
    finished: "",
  },
  finishGame: "Finish Game",
  closeVoting: "Close voting",
  trueIsCorrect: "True is correct",
  falseIsCorrect: "False is correct",
  showLeaderboard: "Show Leaderboard",
  nextAdHoc: "Next Ad Hoc Question",
  backToQuiz: "Back to the Quiz",
  adHocMode: "Ad Hoc mode",
  winner: "Winner",
  coWinners: "Co-winners",
  finalLeaderboard: "Final Leaderboard",
  leaderboard: "Leaderboard",
  adHocOf: (slot: number, total: number) => `Ad Hoc ${slot} of ${total}`,
  questionOf: (position: number, count: number) => `Question ${position} of ${count}`,
  adHocTitle: (slot: number) => `True/False ${slot}`,
  answerOptionsAria: "Answer options",
  correctMark: " ✓ Correct",
  answeredCount: (n: number) => `${n} answered`,
  answersClosedSuffix: " · answers closed",
  qrAlt: "QR code to join the Game",
  scanToJoin: "Scan to join",
  orOpenAddress: "or open",
  orEnterCode: "and enter the Game code",
  joinCodeLabel: "Game code",
  players: "Players",
  waitingFirstPlayer: "Waiting for the first Player…",

  // Player View
  scanQr: "Scan the QR code on the screen to join the Game, or type the Game code shown there.",
  gameCodeLabel: "Game code",
  gameCodeSubmit: "Continue",
  gameAlreadyOver: "This Game is already over.",
  randomNameInfo: "You get a random funny name. No sign-up needed.",
  teamCheckbox: "We're a couple or group on one phone",
  joinGame: "Join the Game",
  gameOver: "Game over",
  yourScore: "Your Score:",
  youWon: "You won! 🏆",
  finishedAtRank: (rank: number) => `You finished at rank ${rank}`,
  correct: "Correct!",
  tooLate: "Too late",
  wrong: "Wrong",
  pointsWord: "points",
  scoreWord: "Score",
  rank: "Rank",
  correctAnswerIs: (answer: string) => `Correct answer: ${answer}`,
  adHocListen: (slot: number, total: number) => `Ad Hoc ${slot} of ${total}: listen to the Host`,
  answerLocked: "Answer locked in. Waiting for the others…",
  answersClosed: "Answers are closed.",
  youAre: "You are",
  playingAsTeam: "Playing as a Team",
  waitingForHost: "Waiting for the Host to start…",
};

export type Messages = typeof en;

const de: Messages = {
  appTitle: "Geburtstagsquiz",
  hostEditor: "Host-Editor",
  help: "Hilfe",
  presenterScreen: "Präsentationsbildschirm",
  playerView: "Spieleransicht",
  loading: "Lädt…",
  requestFailed: (status) => `Anfrage fehlgeschlagen (${status})`,
  team: " · Team",

  allQuizzes: "← Alle Quizze",
  quizTitle: "Quiz-Titel",
  saveTitle: "Titel speichern",
  language: "Sprache",
  saveLanguage: "Sprache speichern",
  adHocLabel: "Ad-hoc-Fragen (Wahr/Falsch, von dir während des Spiels vorgelesen)",
  saveAdHocCount: "Ad-hoc-Anzahl speichern",
  runIt: "Durchführen",
  startGame: "Spiel starten",
  addQuestionFirst: "Füge zuerst mindestens eine Frage hinzu.",
  startHint: "Beim Start eines Spiels wird das Quiz kopiert. Spätere Änderungen betreffen ein laufendes Spiel nicht.",
  questionsHeading: (n) => `Fragen (${n})`,
  newQuestion: "Neue Frage",
  addQuestion: "Frage hinzufügen",
  saveQuestion: "Frage speichern",

  hostPassword: "Host-Passwort",
  password: "Passwort",
  open: "Öffnen",

  yourQuizzes: "Deine Quizze",
  noQuizYet: "Noch kein Quiz. Erstelle unten dein erstes.",
  createQuizHeading: "Quiz erstellen",
  passwordHint: "Du brauchst dieses Passwort, um das Quiz zu bearbeiten und den Präsentationsbildschirm zu öffnen.",
  createQuiz: "Quiz erstellen",

  questionType: "Fragetyp",
  multipleChoice: "Multiple Choice",
  trueFalse: "Wahr/Falsch",
  questionText: "Fragetext",
  correctAnswer: "Richtige Antwort",
  isCorrect: (label) => `${label} ist richtig`,
  trueLabel: "Wahr",
  falseLabel: "Falsch",
  answerOptions: "Antwortmöglichkeiten (wähle die richtige aus)",
  optionIsCorrect: (n) => `Option ${n} ist richtig`,
  option: (n) => `Option ${n}`,
  removeOption: (n) => `Option ${n} entfernen`,
  addOption: "Option hinzufügen",
  timeLimitSeconds: "Zeitlimit (Sekunden)",
  cancel: "Abbrechen",

  pictures: "Bilder",
  picturesHint: (max) =>
    `Bis zu ${max} Bilder. Der Präsentationsbildschirm ordnet sie selbst um die Frage an, wie Abzüge in einem Fotobuch.`,
  picturesAfterSave: "Bilder kannst du hinzufügen, sobald die Frage gespeichert ist.",
  addPictures: "Bilder hinzufügen",
  pictureAlt: (n) => `Bild ${n} dieser Frage`,
  removePicture: (n) => `Bild ${n} entfernen`,
  tooManyPictures: (max) => `Eine Frage kann höchstens ${max} Bilder haben`,
  uploadingPictures: "Wird hochgeladen…",
  presenterPreview: "Vorschau des Präsentationsbildschirms",
  correctMarker: "(richtig)",
  timeLimit: (n) => `Zeitlimit: ${n} s`,
  edit: "Bearbeiten",
  moveUp: "Nach oben",
  moveDown: "Nach unten",
  delete: "Löschen",
  confirmDeleteQuestion: "Diese Frage löschen?",

  aliases: "Aliase",
  aliasesHint: "Lustige Namen für deine Gäste. Die Spieler bekommen zuerst diese; sind sie aufgebraucht, werden zufällige eingebaute Namen verwendet.",
  aliasCount: (have, expected) => `${have} von ${expected} Aliasen verfasst`,
  aliasMissing: (n) => ` (${n} weitere nötig; der Rest bekommt eingebaute Namen)`,
  aliasEnough: " (genug für alle)",
  expectedPlayers: "Erwartete Spieler",
  saveExpected: "Erwartete Spieler speichern",
  deleteAlias: (name) => `Alias ${name} löschen`,
  aliasName: "Alias-Name",
  aliasIcon: "Alias-Symbol",
  pickIcon: "Symbol auswählen",
  useIcon: (icon) => `Symbol ${icon} verwenden`,
  addAlias: "Alias hinzufügen",

  startFromHostBefore: "Starte ein Spiel im ",
  startFromHostAfter: ", um es hier anzuzeigen.",
  nextLabel: {
    lobby: "Erste Frage zeigen",
    question: "Antworten schließen",
    closed: "Antwort aufdecken",
    revealed: "Rangliste zeigen",
    leaderboard: "Nächste Frage",
    finished: "",
  },
  finishGame: "Spiel beenden",
  closeVoting: "Abstimmung schließen",
  trueIsCorrect: "Wahr ist richtig",
  falseIsCorrect: "Falsch ist richtig",
  showLeaderboard: "Rangliste zeigen",
  nextAdHoc: "Nächste Ad-hoc-Frage",
  backToQuiz: "Zurück zum Quiz",
  adHocMode: "Ad-hoc-Modus",
  winner: "Gewinner",
  coWinners: "Gemeinsame Gewinner",
  finalLeaderboard: "Endstand",
  leaderboard: "Rangliste",
  adHocOf: (slot, total) => `Ad hoc ${slot} von ${total}`,
  questionOf: (position, count) => `Frage ${position} von ${count}`,
  adHocTitle: (slot) => `Wahr/Falsch ${slot}`,
  answerOptionsAria: "Antwortmöglichkeiten",
  correctMark: " ✓ Richtig",
  answeredCount: (n) => `${n} geantwortet`,
  answersClosedSuffix: " · Antworten geschlossen",
  qrAlt: "QR-Code zum Beitreten",
  scanToJoin: "Scannen zum Beitreten",
  orOpenAddress: "oder öffne",
  orEnterCode: "und gib den Spielcode ein",
  joinCodeLabel: "Spielcode",
  players: "Spieler",
  waitingFirstPlayer: "Warte auf den ersten Spieler…",

  scanQr: "Scanne den QR-Code auf dem Bildschirm, um dem Spiel beizutreten, oder gib den dort gezeigten Spielcode ein.",
  gameCodeLabel: "Spielcode",
  gameCodeSubmit: "Weiter",
  gameAlreadyOver: "Dieses Spiel ist bereits beendet.",
  randomNameInfo: "Du bekommst einen zufälligen lustigen Namen. Keine Anmeldung nötig.",
  teamCheckbox: "Wir sind ein Paar oder eine Gruppe an einem Handy",
  joinGame: "Dem Spiel beitreten",
  gameOver: "Spiel vorbei",
  yourScore: "Dein Punktestand:",
  youWon: "Du hast gewonnen! 🏆",
  finishedAtRank: (rank) => `Du bist auf Platz ${rank}`,
  correct: "Richtig!",
  tooLate: "Zu spät",
  wrong: "Falsch",
  pointsWord: "Punkte",
  scoreWord: "Punktestand",
  rank: "Platz",
  correctAnswerIs: (answer) => `Richtige Antwort: ${answer}`,
  adHocListen: (slot, total) => `Ad hoc ${slot} von ${total}: hör dem Host zu`,
  answerLocked: "Antwort gespeichert. Warte auf die anderen…",
  answersClosed: "Die Antworten sind geschlossen.",
  youAre: "Du bist",
  playingAsTeam: "Du spielst als Team",
  waitingForHost: "Warte, bis der Host startet…",
};

const catalogs: Record<Language, Messages> = { en, de };

export const messagesFor = (language: Language | undefined): Messages => catalogs[language ?? browserLanguage()];

/** The first browser language we support, else English. */
export function browserLanguage(): Language {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const base = tag?.toLowerCase().split("-")[0];
    if (base === "en" || base === "de") return base;
  }
  return "en";
}

let active: Language | undefined;
/** The Language the screen shown right now speaks; sent with API requests so server messages match it. */
export const activeLanguage = (): Language => active ?? browserLanguage();

const Context = createContext<Language | undefined>(undefined);

/** Everything inside speaks `language`; without one, the browser's language. */
export function LanguageProvider({ language, children }: { language?: Language; children: ComponentChildren }) {
  active = language;
  document.documentElement.lang = language ?? browserLanguage();
  return <Context.Provider value={language}>{children}</Context.Provider>;
}

export const useT = (): Messages => messagesFor(useContext(Context));

import { activeLanguage, messagesFor, type Language } from "./i18n.tsx";

/** A Picture of a Question; `width`, `height` and `seed` decide its place in the photo-book layout. */
export interface PictureData {
  id: string;
  url: string;
  width: number;
  height: number;
  seed: number;
}

export interface QuestionData {
  id: number;
  kind: "multiple_choice" | "true_false";
  text: string;
  options: string[];
  correctIndex: number;
  timeLimitSeconds: number;
  pictures: PictureData[];
}

/** What the Question form sends; Pictures are added and removed on their own. */
export type QuestionInput = Omit<QuestionData, "id" | "pictures">;

export interface AliasData {
  name: string;
  icon: string;
}

export interface QuizData {
  id: string;
  title: string;
  language: Language;
  adHocCount: number;
  expectedPlayers: number;
  aliases: AliasData[];
  questions: QuestionData[];
}

export interface QuizSummary {
  id: string;
  title: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GameData {
  id: string;
  title: string;
  status: "lobby" | "running" | "finished";
  quizId: string;
  language: Language;
  joinUrl: string;
  shortUrl: string;
  joinCode: string | null;
  questionCount: number;
}

export type Phase = "lobby" | "question" | "closed" | "revealed" | "leaderboard" | "finished";

export interface LeaderboardRow {
  rank: number;
  alias: string;
  icon: string;
  isTeam: boolean;
  score: number;
  /** Rank on the previous Leaderboard; null on the first one. */
  previousRank: number | null;
  /** Points gained in the last Question (the most recently revealed one, prepared or Ad Hoc). */
  gained: number;
}

/** The top three places of the final Leaderboard, revealed by the Host third place first (see the server's Podium). */
export interface Podium {
  /** The occupied places in reveal order (3rd, 2nd, 1st); a tie leaves the place below it out. */
  places: { place: number; players: LeaderboardRow[] }[];
  /** How many of them the Host has revealed. */
  revealed: number;
}

export interface PlayState {
  phase: Phase;
  position: number;
  questionCount: number;
  serverNow: number;
  question: {
    text: string;
    options: string[];
    pictures: PictureData[];
    timeLimitSeconds: number;
    openedAt: number;
    correctIndex?: number;
  } | null;
  answeredCount: number;
  adHoc: { slot: number; total: number } | null;
  adHocLeft: number;
  leaderboard: LeaderboardRow[] | null;
  /** Only once the Game is finished. */
  podium: Podium | null;
  /** The Pictures behind the Podium (up to 12); only once the Game is finished. */
  collage: PictureData[] | null;
}

/** The step the Host's screen showed, so a repeated press never moves the Game twice. */
export interface Seen {
  phase: Phase;
  position: number;
  podiumRevealed: number;
}

/** What the Host can ask for besides "the next phase" (see the server's AdvanceOptions). */
export interface AdvanceOptions {
  to?: "adhoc" | "quiz";
  correctIndex?: number;
}

export interface PlayerData {
  alias: string;
  icon: string;
  isTeam: boolean;
  score: number;
  /** The Player's answer to the current Question, if given. */
  answer?: { choiceIndex: number } | null;
  /** From the reveal on. */
  result?: { correct: boolean; points: number; rank: number; previousRank: number | null; correctIndex: number; correctOption: string };
}

export interface LobbyData {
  status: GameData["status"];
  players: Pick<PlayerData, "alias" | "icon" | "isTeam">[];
  play: PlayState;
}

const tokenKey = (quizId: string) => `host-token:${quizId}`;
export const getToken = (quizId: string) => localStorage.getItem(tokenKey(quizId));
export const saveToken = (quizId: string, token: string) => localStorage.setItem(tokenKey(quizId), token);
const playerTokenKey = (gameId: string) => `player-token:${gameId}`;
export const getPlayerToken = (gameId: string) => localStorage.getItem(playerTokenKey(gameId));
export const savePlayerToken = (gameId: string, token: string) => localStorage.setItem(playerTokenKey(gameId), token);
export const forgetPlayerToken = (gameId: string) => localStorage.removeItem(playerTokenKey(gameId));
export const forgetToken = (quizId: string) => localStorage.removeItem(tokenKey(quizId));

async function request<T>(method: string, path: string, init: { token?: string | null; body?: BodyInit; type?: string } = {}) {
  // Server messages come back in the language of the screen that asked.
  const headers: Record<string, string> = { "x-language": activeLanguage() };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers["content-type"] = init.type ?? "application/json";
  const res = await fetch(path, { method, headers, body: init.body });
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, error ?? messagesFor(activeLanguage()).requestFailed(res.status));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (value: unknown) => JSON.stringify(value);

export const api = {
  startGame: (quizId: string, token: string) =>
    request<{ id: string; joinUrl: string }>("POST", `/api/quizzes/${quizId}/games`, { token, body: json({}) }),
  presenterGame: (gameId: string, token: string) => request<GameData>("GET", `/api/games/${gameId}/presenter`, { token }),
  advance: (
    gameId: string,
    token: string,
    seen: Seen,
    options: AdvanceOptions = {},
  ) => request<PlayState>("POST", `/api/games/${gameId}/advance`, { token, body: json({ ...seen, ...options }) }),
  answer: (gameId: string, token: string, choiceIndex: number) =>
    request<{ accepted: true }>("POST", `/api/games/${gameId}/answers`, { token, body: json({ choiceIndex }) }),
  gameByCode: (code: string) => request<{ gameId: string }>("GET", `/api/games/by-code/${encodeURIComponent(code.trim())}`),
  getGame: (gameId: string) => request<GameData>("GET", `/api/games/${gameId}`),
  joinGame: (gameId: string, isTeam: boolean) =>
    request<{ token: string; player: PlayerData }>("POST", `/api/games/${gameId}/players`, { body: json({ isTeam }) }),
  me: (gameId: string, token: string) => request<PlayerData>("GET", `/api/games/${gameId}/players/me`, { token }),
  listQuizzes: () => request<QuizSummary[]>("GET", "/api/quizzes"),
  createQuiz: (title: string, password: string, language: Language) =>
    request<{ id: string; token: string }>("POST", "/api/quizzes", { body: json({ title, password, language }) }),
  login: (id: string, password: string) =>
    request<{ token: string }>("POST", `/api/quizzes/${id}/login`, { body: json({ password }) }),
  getQuiz: (id: string, token: string) => request<QuizData>("GET", `/api/quizzes/${id}`, { token }),
  renameQuiz: (id: string, token: string, title: string) =>
    request<QuizSummary>("PATCH", `/api/quizzes/${id}`, { token, body: json({ title }) }),
  setLanguage: (id: string, token: string, language: Language) =>
    request<QuizSummary & { language: Language }>("PATCH", `/api/quizzes/${id}`, { token, body: json({ language }) }),
  setAdHocCount: (id: string, token: string, adHocCount: number) =>
    request<QuizSummary & { adHocCount: number }>("PATCH", `/api/quizzes/${id}`, { token, body: json({ adHocCount }) }),
  setExpectedPlayers: (id: string, token: string, expectedPlayers: number) =>
    request<QuizSummary>("PATCH", `/api/quizzes/${id}`, { token, body: json({ expectedPlayers }) }),
  setAliases: (id: string, token: string, aliases: AliasData[]) =>
    request<AliasData[]>("PUT", `/api/quizzes/${id}/aliases`, { token, body: json({ aliases }) }),
  addQuestion: (id: string, token: string, question: QuestionInput) =>
    request<QuestionData>("POST", `/api/quizzes/${id}/questions`, { token, body: json(question) }),
  updateQuestion: (id: string, token: string, questionId: number, question: QuestionInput) =>
    request<QuestionData>("PUT", `/api/quizzes/${id}/questions/${questionId}`, { token, body: json(question) }),
  deleteQuestion: (id: string, token: string, questionId: number) =>
    request<void>("DELETE", `/api/quizzes/${id}/questions/${questionId}`, { token }),
  reorder: (id: string, token: string, order: number[]) =>
    request<QuestionData[]>("PUT", `/api/quizzes/${id}/questions/order`, { token, body: json({ order }) }),
  /** `seed`: the layout seed a preview already used (new Questions); otherwise the server picks one. */
  addPicture: (id: string, token: string, questionId: number, file: File, seed?: number) =>
    request<QuestionData>("POST", `/api/quizzes/${id}/questions/${questionId}/pictures${seed === undefined ? "" : `?seed=${seed}`}`, {
      token,
      body: file,
      type: file.type || "application/octet-stream",
    }),
  removePicture: (id: string, token: string, questionId: number, pictureId: string) =>
    request<void>("DELETE", `/api/quizzes/${id}/questions/${questionId}/pictures/${encodeURIComponent(pictureId)}`, { token }),
};

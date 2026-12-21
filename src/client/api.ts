export interface QuestionData {
  id: number;
  text: string;
  options: string[];
  correctIndex: number;
  timeLimitSeconds: number;
  imageUrl: string | null;
}

export interface QuizData {
  id: string;
  title: string;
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

const tokenKey = (quizId: string) => `host-token:${quizId}`;
export const getToken = (quizId: string) => localStorage.getItem(tokenKey(quizId));
export const saveToken = (quizId: string, token: string) => localStorage.setItem(tokenKey(quizId), token);
export const forgetToken = (quizId: string) => localStorage.removeItem(tokenKey(quizId));

async function request<T>(method: string, path: string, init: { token?: string | null; body?: BodyInit; type?: string } = {}) {
  const headers: Record<string, string> = {};
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers["content-type"] = init.type ?? "application/json";
  const res = await fetch(path, { method, headers, body: init.body });
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, error ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (value: unknown) => JSON.stringify(value);

export const api = {
  listQuizzes: () => request<QuizSummary[]>("GET", "/api/quizzes"),
  createQuiz: (title: string, password: string) =>
    request<{ id: string; token: string }>("POST", "/api/quizzes", { body: json({ title, password }) }),
  login: (id: string, password: string) =>
    request<{ token: string }>("POST", `/api/quizzes/${id}/login`, { body: json({ password }) }),
  getQuiz: (id: string, token: string) => request<QuizData>("GET", `/api/quizzes/${id}`, { token }),
  renameQuiz: (id: string, token: string, title: string) =>
    request<QuizSummary>("PATCH", `/api/quizzes/${id}`, { token, body: json({ title }) }),
  addQuestion: (id: string, token: string, question: Omit<QuestionData, "id" | "imageUrl">) =>
    request<QuestionData>("POST", `/api/quizzes/${id}/questions`, { token, body: json(question) }),
  updateQuestion: (id: string, token: string, questionId: number, question: Omit<QuestionData, "id" | "imageUrl">) =>
    request<QuestionData>("PUT", `/api/quizzes/${id}/questions/${questionId}`, { token, body: json(question) }),
  deleteQuestion: (id: string, token: string, questionId: number) =>
    request<void>("DELETE", `/api/quizzes/${id}/questions/${questionId}`, { token }),
  reorder: (id: string, token: string, order: number[]) =>
    request<QuestionData[]>("PUT", `/api/quizzes/${id}/questions/order`, { token, body: json({ order }) }),
  uploadImage: (id: string, token: string, questionId: number, file: File) =>
    request<QuestionData>("PUT", `/api/quizzes/${id}/questions/${questionId}/image`, {
      token,
      body: file,
      type: file.type || "application/octet-stream",
    }),
  deleteImage: (id: string, token: string, questionId: number) =>
    request<void>("DELETE", `/api/quizzes/${id}/questions/${questionId}/image`, { token }),
};

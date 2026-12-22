import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let app: ReturnType<typeof createApp>;

beforeEach(() => {
  const db = openDatabase(":memory:");
  app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
});

const json = (method: string, path: string, body?: unknown, token?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function createQuiz(title = "Anna's 40th", password = "cake") {
  const res = await json("POST", "/api/quizzes", { title, password });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; token: string };
}

describe("Quiz and Host password", () => {
  it("creating a Quiz returns an id and a Host token that opens it", async () => {
    const { id, token } = await createQuiz();
    const res = await json("GET", `/api/quizzes/${id}`, undefined, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, title: "Anna's 40th", questions: [] });
  });

  it("rejects editing endpoints without the Host password token", async () => {
    const { id } = await createQuiz();
    expect((await json("GET", `/api/quizzes/${id}`)).status).toBe(401);
    expect((await json("PATCH", `/api/quizzes/${id}`, { title: "x" })).status).toBe(401);
    expect((await json("PATCH", `/api/quizzes/${id}`, { title: "x" }, "wrong-token")).status).toBe(401);
  });

  it("a token for one Quiz does not open another Quiz", async () => {
    const a = await createQuiz("A", "pw-a");
    const b = await createQuiz("B", "pw-b");
    expect((await json("GET", `/api/quizzes/${b.id}`, undefined, a.token)).status).toBe(401);
  });

  it("logging in needs the right password", async () => {
    const { id } = await createQuiz("A", "secret");
    expect((await json("POST", `/api/quizzes/${id}/login`, { password: "nope" })).status).toBe(401);
    const ok = await json("POST", `/api/quizzes/${id}/login`, { password: "secret" });
    expect(ok.status).toBe(200);
    const { token } = (await ok.json()) as { token: string };
    expect((await json("GET", `/api/quizzes/${id}`, undefined, token)).status).toBe(200);
  });

  it("refuses a Quiz without a title or with a too short password", async () => {
    expect((await json("POST", "/api/quizzes", { title: "", password: "cake" })).status).toBe(400);
    expect((await json("POST", "/api/quizzes", { title: "T", password: "ab" })).status).toBe(400);
  });

  it("lists Quizzes by id and title only, and the Host can rename one", async () => {
    const { id, token } = await createQuiz("Old", "cake");
    expect(await (await json("GET", "/api/quizzes")).json()).toEqual([{ id, title: "Old" }]);
    expect((await json("PATCH", `/api/quizzes/${id}`, { title: "New" }, token)).status).toBe(200);
    expect(await (await json("GET", "/api/quizzes")).json()).toEqual([{ id, title: "New" }]);
  });
});

const validQuestion = {
  text: "Where did Anna go on her first holiday?",
  options: ["Italy", "Spain", "Greece"],
  correctIndex: 1,
};

async function addQuestion(id: string, token: string, body: object = validQuestion) {
  const res = await json("POST", `/api/quizzes/${id}/questions`, body, token);
  return { res, question: (await res.json()) as Record<string, any> };
}

const readQuiz = async (id: string, token: string) =>
  (await (await json("GET", `/api/quizzes/${id}`, undefined, token)).json()) as { questions: Record<string, any>[] };

describe("multiple-choice Questions", () => {
  it("adds a Question with a default time limit of 20 s and shows it in the Quiz", async () => {
    const { id, token } = await createQuiz();
    const { res, question } = await addQuestion(id, token);
    expect(res.status).toBe(201);
    expect(question).toMatchObject({ ...validQuestion, timeLimitSeconds: 20, pictures: [] });
    expect((await readQuiz(id, token)).questions).toEqual([question]);
  });

  it("edits a Question including its time limit", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const res = await json(
      "PUT",
      `/api/quizzes/${id}/questions/${question.id}`,
      { text: "New text?", options: ["a", "b"], correctIndex: 0, timeLimitSeconds: 45 },
      token,
    );
    expect(res.status).toBe(200);
    expect((await readQuiz(id, token)).questions[0]).toMatchObject({
      text: "New text?",
      options: ["a", "b"],
      correctIndex: 0,
      timeLimitSeconds: 45,
    });
  });

  it("deletes a Question", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    expect((await json("DELETE", `/api/quizzes/${id}/questions/${question.id}`, undefined, token)).status).toBe(204);
    expect((await readQuiz(id, token)).questions).toEqual([]);
  });

  it("rejects invalid Questions", async () => {
    const { id, token } = await createQuiz();
    const bad = [
      { ...validQuestion, text: " " },
      { ...validQuestion, options: ["only one"] },
      { ...validQuestion, options: ["a", ""] },
      { ...validQuestion, options: ["a", "b", "c", "d", "e", "f", "g"] },
      { ...validQuestion, correctIndex: 3 },
      { ...validQuestion, correctIndex: -1 },
      { ...validQuestion, timeLimitSeconds: 1 },
      { ...validQuestion, timeLimitSeconds: 500 },
    ];
    for (const body of bad) expect((await addQuestion(id, token, body)).res.status, JSON.stringify(body)).toBe(400);
    expect((await readQuiz(id, token)).questions).toEqual([]);
  });

  it("rejects every Question endpoint without the Host password token", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const base = `/api/quizzes/${id}/questions`;
    const attempts = [
      json("POST", base, validQuestion),
      json("PUT", `${base}/${question.id}`, validQuestion),
      json("DELETE", `${base}/${question.id}`),
      json("PUT", `${base}/order`, { order: [question.id] }),
      app.request(`${base}/${question.id}/pictures`, { method: "POST", body: "x" }),
      json("DELETE", `${base}/${question.id}/pictures/abc`),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(401);
    expect((await readQuiz(id, token)).questions).toEqual([question]);
  });

  it("does not let a token edit another Quiz's Question", async () => {
    const a = await createQuiz("A", "pw-a");
    const b = await createQuiz("B", "pw-b");
    const { question } = await addQuestion(b.id, b.token);
    const res = await json("DELETE", `/api/quizzes/${a.id}/questions/${question.id}`, undefined, a.token);
    expect(res.status).toBe(404);
    expect((await readQuiz(b.id, b.token)).questions).toHaveLength(1);
  });
});

describe("true/false Questions", () => {
  const trueFalse = { kind: "true_false", text: "Anna has never missed a bus.", correctIndex: 1 };

  it("adds a true/false Question whose options are always True and False", async () => {
    const { id, token } = await createQuiz();
    const added = (await addQuestion(id, token, trueFalse)).question;
    expect(added).toMatchObject({ kind: "true_false", options: ["True", "False"], correctIndex: 1, timeLimitSeconds: 20 });
    const quiz = (await (await json("GET", `/api/quizzes/${id}`, undefined, token)).json()) as any;
    expect(quiz.questions[0]).toMatchObject({ kind: "true_false", options: ["True", "False"] });
  });

  it("ignores options sent for a true/false Question and rejects a correct answer other than True or False", async () => {
    const { id, token } = await createQuiz();
    const added = (await addQuestion(id, token, { ...trueFalse, options: ["x", "y", "z"] })).question;
    expect(added.options).toEqual(["True", "False"]);
    expect((await json("POST", `/api/quizzes/${id}/questions`, { ...trueFalse, correctIndex: 2 }, token)).status).toBe(400);
  });

  it("keeps a Question's kind when it is edited, and multiple choice stays the default kind", async () => {
    const { id, token } = await createQuiz();
    const added = (await addQuestion(id, token, trueFalse)).question;
    const edited = await json("PUT", `/api/quizzes/${id}/questions/${added.id}`, { ...trueFalse, text: "Edited?", correctIndex: 0 }, token);
    expect(await edited.json()).toMatchObject({ kind: "true_false", text: "Edited?", correctIndex: 0, options: ["True", "False"] });
    expect((await addQuestion(id, token)).question.kind).toBe("multiple_choice");
  });

  it("rejects an unknown kind", async () => {
    const { id, token } = await createQuiz();
    expect((await json("POST", `/api/quizzes/${id}/questions`, { ...trueFalse, kind: "essay" }, token)).status).toBe(400);
  });
});

describe("Ad Hoc Question count", () => {
  it("is 0 by default and the Host sets it per Quiz, with or without renaming", async () => {
    const { id, token } = await createQuiz();
    const read = async () => (await (await json("GET", `/api/quizzes/${id}`, undefined, token)).json()) as any;
    expect((await read()).adHocCount).toBe(0);
    expect((await json("PATCH", `/api/quizzes/${id}`, { adHocCount: 3 }, token)).status).toBe(200);
    expect(await read()).toMatchObject({ adHocCount: 3, title: "Anna's 40th" });
    expect((await json("PATCH", `/api/quizzes/${id}`, { title: "Renamed" }, token)).status).toBe(200);
    expect(await read()).toMatchObject({ adHocCount: 3, title: "Renamed" });
  });

  it("rejects a count that is not a whole number from 0 to 20, and an empty change", async () => {
    const { id, token } = await createQuiz();
    for (const adHocCount of [-1, 21, 1.5, "2", null])
      expect((await json("PATCH", `/api/quizzes/${id}`, { adHocCount }, token)).status).toBe(400);
    expect((await json("PATCH", `/api/quizzes/${id}`, {}, token)).status).toBe(400);
  });
});

describe("reordering Questions", () => {
  async function quizWithThree() {
    const { id, token } = await createQuiz();
    const ids: number[] = [];
    for (const text of ["one?", "two?", "three?"])
      ids.push((await addQuestion(id, token, { ...validQuestion, text })).question.id);
    return { id, token, ids };
  }
  const order = async (id: string, token: string) => (await readQuiz(id, token)).questions.map((q) => q.text);

  it("new Questions are appended in the order they were added", async () => {
    const { id, token } = await quizWithThree();
    expect(await order(id, token)).toEqual(["one?", "two?", "three?"]);
  });

  it("applies the new order given as a list of Question ids", async () => {
    const { id, token, ids } = await quizWithThree();
    const res = await json("PUT", `/api/quizzes/${id}/questions/order`, { order: [ids[2], ids[0], ids[1]] }, token);
    expect(res.status).toBe(200);
    expect(await order(id, token)).toEqual(["three?", "one?", "two?"]);
  });

  it("keeps the order after deleting a Question and adding another", async () => {
    const { id, token, ids } = await quizWithThree();
    await json("PUT", `/api/quizzes/${id}/questions/order`, { order: [ids[2], ids[1], ids[0]] }, token);
    await json("DELETE", `/api/quizzes/${id}/questions/${ids[1]}`, undefined, token);
    await addQuestion(id, token, { ...validQuestion, text: "four?" });
    expect(await order(id, token)).toEqual(["three?", "one?", "four?"]);
  });

  it("rejects an order that is not exactly this Quiz's Questions", async () => {
    const { id, token, ids } = await quizWithThree();
    for (const bad of [[ids[0], ids[1]], [ids[0], ids[0], ids[1]], [...ids, 9999], "nope"]) {
      const res = await json("PUT", `/api/quizzes/${id}/questions/order`, { order: bad }, token);
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    expect(await order(id, token)).toEqual(["one?", "two?", "three?"]);
  });
});

describe("Pictures", () => {
  const upload = (id: string, questionId: number, token: string, body: BodyInit, type = "image/png") =>
    app.request(`/api/quizzes/${id}/questions/${questionId}/pictures`, {
      method: "POST",
      headers: { "content-type": type, authorization: `Bearer ${token}` },
      body,
    });

  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 90 } } })
      .png()
      .toBuffer();

  async function questionWithPicture(width = 4000, height = 3000) {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const res = await upload(id, question.id, token, new Uint8Array(await png(width, height)));
    return { id, token, question, res, updated: (await res.json()) as Record<string, any> };
  }

  it("stores a copy resized to 1280 px on the longest edge and serves it from the Picture's url", async () => {
    const { res, updated } = await questionWithPicture(3000, 4000);
    expect(res.status).toBe(201);
    expect(updated.pictures).toEqual([
      { id: expect.stringMatching(/^\w+$/), url: expect.stringMatching(/^\/api\/pictures\/\w+$/), width: 960, height: 1280, seed: expect.any(Number) },
    ]);

    const picture = await app.request(updated.pictures[0].url);
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(await picture.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 960, 1280]);
  });

  it("does not enlarge small pictures", async () => {
    const { updated } = await questionWithPicture(400, 300);
    expect(updated.pictures[0]).toMatchObject({ width: 400, height: 300 });
    const meta = await sharp(Buffer.from(await (await app.request(updated.pictures[0].url)).arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([400, 300]);
  });

  it("keeps up to 4 Pictures in upload order and refuses a 5th with a message in the Quiz's Language", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const sizes = [[400, 300], [300, 400], [500, 500], [640, 360]];
    for (const [w, h] of sizes) expect((await upload(id, question.id, token, new Uint8Array(await png(w, h)))).status).toBe(201);
    const pictures = (await readQuiz(id, token)).questions[0].pictures as { width: number; height: number }[];
    expect(pictures.map((p) => [p.width, p.height])).toEqual(sizes);

    const fifth = await upload(id, question.id, token, new Uint8Array(await png(100, 100)));
    expect(fifth.status).toBe(400);
    expect(await fifth.json()).toEqual({ error: "A Question can have at most 4 Pictures" });
    await json("PATCH", `/api/quizzes/${id}`, { language: "de" }, token);
    const german = await upload(id, question.id, token, new Uint8Array(await png(100, 100)));
    expect(await german.json()).toEqual({ error: "Eine Frage kann höchstens 4 Bilder haben" });
    expect((await readQuiz(id, token)).questions[0].pictures).toHaveLength(4);
  });

  it("removes one Picture and keeps the others", async () => {
    const { id, token, question, updated } = await questionWithPicture(800, 600);
    const second = (await (await upload(id, question.id, token, new Uint8Array(await png(300, 400)))).json()) as Record<string, any>;
    const [first, kept] = second.pictures;
    expect(first).toEqual(updated.pictures[0]);
    const res = await json("DELETE", `/api/quizzes/${id}/questions/${question.id}/pictures/${first.id}`, undefined, token);
    expect(res.status).toBe(204);
    expect((await readQuiz(id, token)).questions[0].pictures).toEqual([kept]);
    expect((await app.request(first.url)).status).toBe(404);
    expect((await app.request(kept.url)).status).toBe(200);
  });

  it("does not remove a Picture through another Question or Quiz", async () => {
    const { id, token, question, updated } = await questionWithPicture(800, 600);
    const { question: other } = await addQuestion(id, token);
    const pictureId = updated.pictures[0].id;
    expect((await json("DELETE", `/api/quizzes/${id}/questions/${other.id}/pictures/${pictureId}`, undefined, token)).status).toBe(404);
    const stranger = await createQuiz();
    const { question: theirs } = await addQuestion(stranger.id, stranger.token);
    expect(
      (await json("DELETE", `/api/quizzes/${stranger.id}/questions/${theirs.id}/pictures/${pictureId}`, undefined, stranger.token)).status,
    ).toBe(404);
    expect((await readQuiz(id, token)).questions.find((q) => q.id === question.id)!.pictures).toHaveLength(1);
  });

  it("keeps a layout seed given with the upload, so a preview made before saving stays true", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const res = await app.request(`/api/quizzes/${id}/questions/${question.id}/pictures?seed=123456`, {
      method: "POST",
      headers: { "content-type": "image/png", authorization: `Bearer ${token}` },
      body: new Uint8Array(await png(400, 300)),
    });
    expect(res.status).toBe(201);
    expect(((await res.json()) as Record<string, any>).pictures[0].seed).toBe(123456);
  });

  it("refuses a layout seed that is not a whole number from 0 to 2^31 - 1", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    for (const seed of ["-1", "2147483648", "1.5", "abc", ""]) {
      const res = await app.request(`/api/quizzes/${id}/questions/${question.id}/pictures?seed=${seed}`, {
        method: "POST",
        headers: { "content-type": "image/png", authorization: `Bearer ${token}` },
        body: new Uint8Array(await png(40, 30)),
      });
      expect(res.status, seed).toBe(400);
    }
    expect((await readQuiz(id, token)).questions[0].pictures).toEqual([]);
  });

  it("rejects files that are not images", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const res = await upload(id, question.id, token, "definitely not an image");
    expect(res.status).toBe(400);
    expect((await readQuiz(id, token)).questions[0].pictures).toEqual([]);
  });

  it("caps the upload size", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const res = await upload(id, question.id, token, new Uint8Array(11 * 1024 * 1024));
    expect(res.status).toBe(413);
  });

  it("deleting a Question removes its Pictures", async () => {
    const { id, token, question, updated } = await questionWithPicture(800, 600);
    await json("DELETE", `/api/quizzes/${id}/questions/${question.id}`, undefined, token);
    expect((await app.request(updated.pictures[0].url)).status).toBe(404);
  });
});

describe("persistence", () => {
  it("keeps Quizzes, Questions, Pictures and the Host password across a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "quiz-"));
    const start = () => {
      const db = openDatabase(join(dir, "quiz.db"));
      app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
      return db;
    };
    try {
      const first = start();
      const { id, token } = await createQuiz("Persistent", "cake");
      const { question } = await addQuestion(id, token);
      const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#369" } }).png().toBuffer();
      const put = await app.request(`/api/quizzes/${id}/questions/${question.id}/pictures`, {
        method: "POST",
        headers: { "content-type": "image/png", authorization: `Bearer ${token}` },
        body: new Uint8Array(image),
      });
      const { pictures } = (await put.json()) as { pictures: { url: string }[] };
      first.close();

      start();
      expect(await (await json("GET", "/api/quizzes")).json()).toEqual([{ id, title: "Persistent" }]);
      const login = await json("POST", `/api/quizzes/${id}/login`, { password: "cake" });
      const reopened = await readQuiz(id, ((await login.json()) as { token: string }).token);
      expect(reopened.questions).toEqual([{ ...question, pictures }]);
      expect((await app.request(pictures[0].url)).status).toBe(200);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("hardening", () => {
  it("answers 400, not 500, to a JSON body of null", async () => {
    const { id, token } = await createQuiz();
    for (const [method, path] of [
      ["POST", "/api/quizzes"],
      ["POST", `/api/quizzes/${id}/login`],
      ["PATCH", `/api/quizzes/${id}`],
      ["POST", `/api/quizzes/${id}/questions`],
      ["PUT", `/api/quizzes/${id}/questions/order`],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: "null",
      });
      expect(res.status, `${method} ${path}`).toBe(path.endsWith("/login") ? 401 : 400);
    }
  });

  it("accepts the Bearer scheme in any letter case", async () => {
    const { id, token } = await createQuiz();
    const res = await app.request(`/api/quizzes/${id}`, { headers: { authorization: `bearer ${token}` } });
    expect(res.status).toBe(200);
  });

  it("locks login for a Quiz after too many wrong passwords, even for the right one", async () => {
    const { id } = await createQuiz("A", "secret");
    for (let i = 0; i < 10; i++)
      expect((await json("POST", `/api/quizzes/${id}/login`, { password: `guess${i}` })).status).toBe(401);
    expect((await json("POST", `/api/quizzes/${id}/login`, { password: "secret" })).status).toBe(429);
  });

  it("does not lock one Quiz because another was attacked", async () => {
    const a = await createQuiz("A", "secret-a");
    const b = await createQuiz("B", "secret-b");
    for (let i = 0; i < 10; i++) await json("POST", `/api/quizzes/${a.id}/login`, { password: "x" + i });
    expect((await json("POST", `/api/quizzes/${b.id}/login`, { password: "secret-b" })).status).toBe(200);
  });

  it("refuses image formats other than JPEG, PNG, WebP and GIF", async () => {
    const { id, token } = await createQuiz();
    const { question } = await addQuestion(id, token);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
    const res = await app.request(`/api/quizzes/${id}/questions/${question.id}/pictures`, {
      method: "POST",
      headers: { "content-type": "image/svg+xml", authorization: `Bearer ${token}` },
      body: svg,
    });
    expect(res.status).toBe(400);
  });

  it("limits the number of Questions per Quiz", async () => {
    const { id, token } = await createQuiz();
    for (let i = 0; i < 100; i++) expect((await addQuestion(id, token)).res.status).toBe(201);
    expect((await addQuestion(id, token)).res.status).toBe(400);
  });
});

describe("Host-authored Aliases", () => {
  const aliasesOf = async (id: string, token: string) =>
    ((await (await json("GET", `/api/quizzes/${id}`, undefined, token)).json()) as { aliases: unknown[] }).aliases;

  it("a new Quiz has no Aliases and no expected Players", async () => {
    const { id, token } = await createQuiz();
    const quiz = (await (await json("GET", `/api/quizzes/${id}`, undefined, token)).json()) as any;
    expect(quiz).toMatchObject({ aliases: [], expectedPlayers: 0 });
  });

  it("saves the list of Aliases in order and returns it with the Quiz", async () => {
    const { id, token } = await createQuiz();
    const list = [
      { name: "Tipsy Aunt Berta", icon: "🍷" },
      { name: "Captain Cake", icon: "🎂" },
    ];
    const res = await json("PUT", `/api/quizzes/${id}/aliases`, { aliases: list }, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(list);
    expect(await aliasesOf(id, token)).toEqual(list);
    await json("PUT", `/api/quizzes/${id}/aliases`, { aliases: [list[1]] }, token);
    expect(await aliasesOf(id, token)).toEqual([list[1]]);
  });

  it("rejects Aliases without the Host token, with a missing name or icon, or with duplicate names", async () => {
    const { id, token } = await createQuiz();
    const put = (aliases: unknown, t?: string) => json("PUT", `/api/quizzes/${id}/aliases`, { aliases }, t);
    expect((await put([{ name: "A", icon: "🎂" }])).status).toBe(401);
    expect((await put([{ name: "", icon: "🎂" }], token)).status).toBe(400);
    expect((await put([{ name: "A", icon: "" }], token)).status).toBe(400);
    expect((await put([{ name: "A", icon: "🎂" }, { name: " a ", icon: "🎈" }], token)).status).toBe(400);
    expect((await put("nope", token)).status).toBe(400);
    expect(await aliasesOf(id, token)).toEqual([]);
  });

  it("stores the number of expected Players", async () => {
    const { id, token } = await createQuiz();
    const res = await json("PATCH", `/api/quizzes/${id}`, { expectedPlayers: 12 }, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ expectedPlayers: 12 });
    expect((await json("PATCH", `/api/quizzes/${id}`, { expectedPlayers: -1 }, token)).status).toBe(400);
  });

  it("joining Players get the authored Aliases before any built-in name", async () => {
    const { id, token } = await createQuiz();
    await json("POST", `/api/quizzes/${id}/questions`, { text: "Q?", options: ["a", "b"], correctIndex: 0 }, token);
    const list = [
      { name: "Tipsy Aunt Berta", icon: "🍷" },
      { name: "Captain Cake", icon: "🎂" },
    ];
    await json("PUT", `/api/quizzes/${id}/aliases`, { aliases: list }, token);
    const game = (await (await json("POST", `/api/quizzes/${id}/games`, {}, token)).json()) as { id: string };
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      const join = (await (await json("POST", `/api/games/${game.id}/players`, { isTeam: false })).json()) as any;
      names.push(join.player.alias);
    }
    expect(names.slice(0, 2).sort()).toEqual(["Captain Cake", "Tipsy Aunt Berta"]);
    expect(list.map((a) => a.name)).not.toContain(names[2]);
  });
});

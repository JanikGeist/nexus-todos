import request = require("supertest");
import { ALICE, BOB, startApp, type IntegrationApp } from "./harness";

/**
 * The list filters of TKT-173 on a real MySQL: the collation decides what
 * `q` matches, and completedAt is a real instant that the Berlin day bounds
 * must catch exactly.
 */
describe("todo list filters (real MySQL)", () => {
  let it_: IntegrationApp;
  const get = (userId: string, query: string) =>
    request(it_.app.getHttpServer())
      .get(`/?${query}`)
      .set(it_.as(userId))
      .expect(200)
      .then((res) => res.body as { items: Array<{ title: string }> });
  const titles = (body: { items: Array<{ title: string }> }) =>
    body.items.map((t) => t.title);

  beforeAll(async () => {
    it_ = await startApp();
    const done = (title: string, completedAt: string, ownerUserId = ALICE) =>
      it_.prisma.todo.create({
        data: {
          ownerUserId,
          title,
          status: "DONE",
          completedAt: new Date(completedAt),
        },
      });
    await it_.prisma.todo.createMany({
      data: [
        { ownerUserId: ALICE, title: "Steuererklärung machen" },
        {
          ownerUserId: ALICE,
          title: "Call dentist",
          description: "Ask about the STEUER receipt",
        },
        { ownerUserId: ALICE, title: "100% sure_thing" },
        {
          ownerUserId: ALICE,
          title: "Water plants",
          dueDate: new Date("2026-12-01"),
        },
        { ownerUserId: BOB, title: "Bobs Steuer" },
      ],
    });
    // Berlin 2026-12-31 runs 2026-12-30T23:00Z to 2026-12-31T23:00Z.
    await done("done before", "2026-12-30T22:59:59Z");
    await done("done at start", "2026-12-30T23:00:00Z");
    await done("done late", "2026-12-31T22:59:59Z");
    await done("done after", "2026-12-31T23:00:00Z");
    await done("bobs done", "2026-12-31T12:00:00Z", BOB);
  });

  afterAll(async () => {
    await it_.close();
  });

  it("finds a todo by words in its title (case and accent insensitive) or its description", async () => {
    const found = titles(await get(ALICE, "q=steuer"));
    expect(found.sort()).toEqual(["Call dentist", "Steuererklärung machen"]);
    expect(titles(await get(ALICE, "q=erklarung"))).toEqual([
      "Steuererklärung machen",
    ]);
  });

  it("treats % and _ in q as plain characters", async () => {
    expect(titles(await get(ALICE, "q=100%25"))).toEqual(["100% sure_thing"]);
    expect(titles(await get(ALICE, "q=sure_t"))).toEqual(["100% sure_thing"]);
    expect(titles(await get(ALICE, "q=%25"))).toEqual(["100% sure_thing"]);
    // As a wildcard, _ would match the "r" of "sure".
    expect(titles(await get(ALICE, "q=su_e"))).toEqual([]);
    expect(titles(await get(ALICE, "q=s%25e"))).toEqual([]);
    expect(titles(await get(ALICE, "q=a%5Cb"))).toEqual([]);
  });

  it("never finds someone else's todo", async () => {
    expect(titles(await get(BOB, "q=steuer"))).toEqual(["Bobs Steuer"]);
  });

  it("lists the backlog with undated=true", async () => {
    const backlog = titles(await get(ALICE, "undated=true&status=OPEN"));
    expect(backlog).not.toContain("Water plants");
    expect(backlog).toContain("Steuererklärung machen");
  });

  it("lists the todos finished on a Berlin day, to the second, newest first", async () => {
    const body = await get(
      ALICE,
      "completedFrom=2026-12-31&completedTo=2026-12-31",
    );
    expect(titles(body)).toEqual(["done late", "done at start"]);
  });

  it("pages a completed list through the cursor without gaps", async () => {
    const first = await request(it_.app.getHttpServer())
      .get("/?completedFrom=2026-12-30&completedTo=2027-01-01&limit=2")
      .set(it_.as(ALICE))
      .expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).not.toBeNull();
    const second = await request(it_.app.getHttpServer())
      .get(
        `/?completedFrom=2026-12-30&completedTo=2027-01-01&limit=2&cursor=${first.body.nextCursor}`,
      )
      .set(it_.as(ALICE))
      .expect(200);
    const all = [...first.body.items, ...second.body.items].map(
      (t: { title: string }) => t.title,
    );
    expect(all).toEqual([
      "done after",
      "done late",
      "done at start",
      "done before",
    ]);
    expect(second.body.nextCursor).toBeNull();
  });

  it("refuses day together with from, and completed* with status=OPEN", async () => {
    await request(it_.app.getHttpServer())
      .get("/?day=2026-12-01&from=2026-12-01")
      .set(it_.as(ALICE))
      .expect(400);
    await request(it_.app.getHttpServer())
      .get("/?completedFrom=2026-12-01&status=OPEN")
      .set(it_.as(ALICE))
      .expect(400);
  });
});

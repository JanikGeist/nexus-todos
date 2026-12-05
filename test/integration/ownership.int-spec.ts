import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import request = require("supertest");
import { openApiOperations } from "@nexusofconstructs/testing";
import { ALICE, BOB, startApp, type IntegrationApp } from "./harness";

/**
 * Bob calls every route on Alice's todo, label and recurring todo, on a real
 * database, each case on newly created ones. Each call must be refused without touching her rows, and every
 * route of the API must be listed here or under COLLECTIONS: a new route
 * without an entry fails the "covers every route" test.
 */
interface Resources {
  todo: string;
  label: string;
  recurring: string;
}

interface Case {
  /** As in the OpenAPI document, e.g. `PATCH /labels/{id}`. */
  operation: string;
  call: (r: Resources) => { path: string; body?: object };
  /** 404 for someone else's resource; 400 where a foreign id is input. */
  status: 404 | 400;
}

const CASES: Case[] = [
  {
    operation: "GET /{id}",
    call: (r) => ({ path: `/${r.todo}` }),
    status: 404,
  },
  {
    operation: "PATCH /{id}",
    call: (r) => ({ path: `/${r.todo}`, body: { title: "bob was here" } }),
    status: 404,
  },
  {
    operation: "PATCH /{id}/fields",
    call: (r) => ({
      path: `/${r.todo}/fields`,
      body: { description: "bob was here" },
    }),
    status: 404,
  },
  {
    operation: "POST /{id}/description/clear",
    call: (r) => ({ path: `/${r.todo}/description/clear` }),
    status: 404,
  },
  {
    operation: "DELETE /{id}",
    call: (r) => ({ path: `/${r.todo}` }),
    status: 404,
  },
  {
    operation: "POST /{id}/complete",
    call: (r) => ({ path: `/${r.todo}/complete` }),
    status: 404,
  },
  {
    operation: "POST /{id}/uncomplete",
    call: (r) => ({ path: `/${r.todo}/uncomplete` }),
    status: 404,
  },
  {
    operation: "POST /batch-delete",
    call: (r) => ({ path: "/batch-delete", body: { ids: [r.todo] } }),
    status: 404,
  },
  {
    operation: "GET /labels/{id}",
    call: (r) => ({ path: `/labels/${r.label}` }),
    status: 404,
  },
  {
    operation: "PATCH /labels/{id}",
    call: (r) => ({ path: `/labels/${r.label}`, body: { name: "bob" } }),
    status: 404,
  },
  {
    operation: "DELETE /labels/{id}",
    call: (r) => ({ path: `/labels/${r.label}` }),
    status: 404,
  },
  {
    operation: "GET /recurring/{id}",
    call: (r) => ({ path: `/recurring/${r.recurring}` }),
    status: 404,
  },
  {
    operation: "PATCH /recurring/{id}",
    call: (r) => ({
      path: `/recurring/${r.recurring}`,
      body: { title: "bob was here" },
    }),
    status: 404,
  },
  {
    operation: "POST /recurring/{id}/pause",
    call: (r) => ({ path: `/recurring/${r.recurring}/pause` }),
    status: 404,
  },
  {
    operation: "DELETE /recurring/{id}",
    call: (r) => ({ path: `/recurring/${r.recurring}` }),
    status: 404,
  },
];

/**
 * Routes on the caller's own collection: covered by the list and create
 * tests below (Bob sees none of Alice's rows and can't attach her labels).
 */
const COLLECTIONS = [
  "GET /",
  "POST /",
  "GET /labels",
  "POST /labels",
  "GET /recurring",
  "POST /recurring",
  "GET /health",
];

describe("owner scoping (real MySQL)", () => {
  let it_: IntegrationApp;
  let alice: Resources;
  // Label names are unique per owner.
  let run = 0;

  const http = () => request(it_.app.getHttpServer());

  /** Everything Alice owns, as stored. */
  async function aliceRows(): Promise<unknown> {
    const where = { ownerUserId: ALICE };
    const orderBy = { id: "asc" } as const;
    const [todos, labels, recurring] = await Promise.all([
      it_.prisma.todo.findMany({ where, orderBy, include: { labels: true } }),
      it_.prisma.label.findMany({ where, orderBy }),
      it_.prisma.recurringTodo.findMany({
        where,
        orderBy,
        include: { labels: true },
      }),
    ]);
    return { todos, labels, recurring };
  }

  beforeAll(async () => {
    it_ = await startApp();
  });

  // Fresh resources for every case: a call that wrongly succeeded (say, Bob's
  // DELETE) must not hide the next case behind a 404 for a missing row.
  beforeEach(async () => {
    const label = await http()
      .post("/labels")
      .set(it_.as(ALICE))
      .send({ name: `alice ${++run}` })
      .expect(201);
    const todo = await http()
      .post("/")
      .set(it_.as(ALICE))
      .send({
        title: "alice's",
        dueDate: "2026-10-20",
        labelIds: [label.body.id],
      })
      .expect(201);
    const recurring = await http()
      .post("/recurring")
      .set(it_.as(ALICE))
      .send({
        title: "alice's daily",
        frequency: "DAILY",
        startDate: "2026-10-20",
        labelIds: [label.body.id],
      })
      .expect(201);
    alice = {
      todo: todo.body.id,
      label: label.body.id,
      recurring: recurring.body.id,
    };
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it("covers every route of the API", () => {
    const document = SwaggerModule.createDocument(
      it_.app,
      new DocumentBuilder().build(),
    );
    const listed = [...CASES.map((c) => c.operation), ...COLLECTIONS].sort();
    expect(openApiOperations(document)).toEqual(listed);
  });

  it.each(CASES)(
    "$operation on Alice's resource: $status for Bob, her rows unchanged",
    async ({ operation, call, status }) => {
      const before = await aliceRows();
      const method = operation.split(" ")[0]!.toLowerCase() as
        "get" | "post" | "patch" | "delete";
      const { path, body } = call(alice);
      const req = http()[method](path).set(it_.as(BOB));
      await (body ? req.send(body) : req).expect(status);
      expect(await aliceRows()).toEqual(before);
    },
  );

  it("lists none of Alice's rows to Bob, even when he filters by her label", async () => {
    for (const path of [
      "/",
      "/labels",
      "/recurring",
      `/?labelId=${alice.label}`,
    ]) {
      const res = await http().get(path).set(it_.as(BOB)).expect(200);
      expect(res.body.items).toEqual([]);
    }
  });

  it("refuses Alice's label on Bob's new todo and recurring todo", async () => {
    const before = await aliceRows();
    await http()
      .post("/")
      .set(it_.as(BOB))
      .send({ title: "bob's", labelIds: [alice.label] })
      .expect(400);
    await http()
      .post("/recurring")
      .set(it_.as(BOB))
      .send({
        title: "bob's",
        frequency: "DAILY",
        startDate: "2026-10-20",
        labelIds: [alice.label],
      })
      .expect(400);
    expect(await it_.prisma.todo.count({ where: { ownerUserId: BOB } })).toBe(
      0,
    );
    expect(await aliceRows()).toEqual(before);
  });

  it("refuses Alice's label on Bob's own todo and recurring todo when he edits them", async () => {
    const before = await aliceRows();
    // Links to her label, wherever they are; Bob's edits must add none.
    const links = () =>
      Promise.all([
        it_.prisma.todoLabel.count({ where: { labelId: alice.label } }),
        it_.prisma.recurringTodoLabel.count({
          where: { labelId: alice.label },
        }),
      ]);
    const todo = await http()
      .post("/")
      .set(it_.as(BOB))
      .send({ title: "bob's" })
      .expect(201);
    const recurring = await http()
      .post("/recurring")
      .set(it_.as(BOB))
      .send({ title: "bob's", frequency: "DAILY", startDate: "2026-10-20" })
      .expect(201);
    const linksBefore = await links();
    await http()
      .patch(`/${todo.body.id}`)
      .set(it_.as(BOB))
      .send({ labelIds: [alice.label] })
      .expect(400);
    await http()
      .patch(`/recurring/${recurring.body.id}`)
      .set(it_.as(BOB))
      .send({ labelIds: [alice.label] })
      .expect(400);
    expect(await links()).toEqual(linksBefore);
    expect(await aliceRows()).toEqual(before);
  });

  it("still serves Alice her own rows (the matrix refused Bob, not everyone)", async () => {
    await http().get(`/${alice.todo}`).set(it_.as(ALICE)).expect(200);
    await http()
      .get(`/recurring/${alice.recurring}`)
      .set(it_.as(ALICE))
      .expect(200);
  });
});

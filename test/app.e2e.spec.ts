import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import request = require("supertest");
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";
import { OIDC_CONFIG } from "@nexusofconstructs/authz";
import {
  createTestOidc,
  type TestOidc,
} from "@nexusofconstructs/authz/testing";

const USER = "11111111-1111-1111-1111-111111111111";
let IDENTITY: Record<string, string>;
let oidc: TestOidc;

// Signed by a local test issuer, verified for real by the guard (TKT-126).
beforeAll(async () => {
  oidc = await createTestOidc();
  IDENTITY = await oidc.headers({
    userId: USER,
    email: "u@example.com",
    username: "u",
    roles: ["ROLE_USER"],
  });
});

function todoRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "t-1",
    ownerUserId: USER,
    title: "x",
    description: null,
    dueDate: null,
    priority: 2,
    status: "OPEN",
    completedAt: null,
    recurringTodoId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    labels: [],
    ...overrides,
  };
}

describe("HTTP routing & validation (e2e)", () => {
  let app: INestApplication;
  let prisma: DeepMockProxy<PrismaService>;

  beforeAll(async () => {
    prisma = mockDeep<PrismaService>();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(OIDC_CONFIG)
      .useValue(oidc.config)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves the todos list at the stripped root (/api/todos → /)", async () => {
    prisma.todo.findMany.mockResolvedValue([]);
    await request(app.getHttpServer()).get("/").set(IDENTITY).expect(200);
  });

  it("reads ?undated=true as a boolean filter, and 400s anything else", async () => {
    prisma.todo.findMany.mockClear();
    prisma.todo.findMany.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get("/?undated=true&status=OPEN")
      .set(IDENTITY)
      .expect(200);
    expect(prisma.todo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dueDate: null, status: "OPEN" }),
      }),
    );
    await request(app.getHttpServer())
      .get("/?undated=yes")
      .set(IDENTITY)
      .expect(400);
  });

  it.each([
    ["a blank q", "q=%20%20"],
    ["a q over 100 characters", `q=${"a".repeat(101)}`],
    ["a bad completedFrom", "completedFrom=2026-12-31T10:00:00Z"],
    ["an impossible completedTo", "completedTo=2026-02-31"],
    ["day together with from", "day=2026-12-01&from=2026-12-01"],
    ["completed* with status=OPEN", "completedFrom=2026-12-01&status=OPEN"],
  ])("400s %s on the list, as Problem Details", async (_label, query) => {
    prisma.todo.findMany.mockClear();
    await request(app.getHttpServer())
      .get(`/?${query}`)
      .set(IDENTITY)
      .expect(400)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(prisma.todo.findMany).not.toHaveBeenCalled();
  });

  it("accepts q and completed* on the list", async () => {
    prisma.todo.findMany.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get("/?q=steuer&completedFrom=2026-12-01&completedTo=2026-12-31")
      .set(IDENTITY)
      .expect(200);
  });

  it("routes /labels to the labels controller (not the todos :id route)", async () => {
    prisma.label.findMany.mockResolvedValue([]);
    await request(app.getHttpServer()).get("/labels").set(IDENTITY).expect(200);
  });

  it("routes /recurring to the recurring controller", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get("/recurring")
      .set(IDENTITY)
      .expect(200);
  });

  it.each(["/", "/labels", "/recurring"])(
    "pages %s as { items, nextCursor } and refuses limit > 200 or a bad cursor",
    async (path) => {
      prisma.todo.findMany.mockResolvedValue([]);
      prisma.label.findMany.mockResolvedValue([]);
      prisma.recurringTodo.findMany.mockResolvedValue([]);
      const res = await request(app.getHttpServer())
        .get(path)
        .query({ limit: 200 })
        .set(IDENTITY)
        .expect(200);
      expect(res.body).toEqual({ items: [], nextCursor: null });
      await request(app.getHttpServer())
        .get(path)
        .query({ limit: 201 })
        .set(IDENTITY)
        .expect(400);
      await request(app.getHttpServer())
        .get(path)
        .query({ cursor: "not-an-id" })
        .set(IDENTITY)
        .expect(400);
    },
  );

  it("routes a UUID path to the todo :id handler", async () => {
    prisma.todo.findUnique.mockResolvedValue(todoRow() as never);
    await request(app.getHttpServer())
      .get(`/${USER}`)
      .set(IDENTITY)
      .expect(200);
  });

  it.each([
    ["get", "/not-a-uuid"],
    ["patch", "/not-a-uuid"],
    ["patch", "/not-a-uuid/fields"],
    ["post", "/not-a-uuid/description/clear"],
    ["delete", "/not-a-uuid"],
    ["post", "/not-a-uuid/complete"],
    ["post", "/not-a-uuid/uncomplete"],
  ])(
    "answers %s %s with a 404 before any lookup (no inline pattern under Express 5)",
    async (method, path) => {
      prisma.todo.findUnique.mockClear();
      prisma.todo.findFirst.mockClear();
      const res = await request(app.getHttpServer())
        [method as "get"](path)
        .set(IDENTITY)
        .send(method === "patch" ? { title: "x" } : undefined)
        .expect(404)
        .expect("Content-Type", /^application\/problem\+json/);
      expect(res.body).toMatchObject({ status: 404, title: "Not Found" });
      expect(prisma.todo.findUnique).not.toHaveBeenCalled();
      expect(prisma.todo.findFirst).not.toHaveBeenCalled();
    },
  );

  describe("description clearing", () => {
    const patch = (path: string, body: object) =>
      request(app.getHttpServer()).patch(path).set(IDENTITY).send(body);

    beforeEach(() => {
      prisma.todo.findUnique.mockResolvedValue(todoRow() as never);
      prisma.todo.update.mockClear();
      prisma.todo.update.mockResolvedValue(todoRow() as never);
    });

    it("PATCH /:id/fields 400s description null and writes nothing", async () => {
      const res = await patch(`/${USER}/fields`, { description: null })
        .expect(400)
        .expect("Content-Type", /^application\/problem\+json/);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([
          { field: "description", message: "description must be a string" },
        ]),
      );
      expect(prisma.todo.update).not.toHaveBeenCalled();
    });

    it.each(["", "   ", "\n\t"])(
      "PATCH /:id/fields 400s a blank description (%j), which would erase it, and writes nothing",
      async (blank) => {
        const res = await patch(`/${USER}/fields`, { description: blank })
          .expect(400)
          .expect("Content-Type", /^application\/problem\+json/);
        expect(JSON.stringify(res.body.errors)).toContain(
          "todos_clear_description",
        );
        expect(prisma.todo.update).not.toHaveBeenCalled();
      },
    );

    it("PATCH /:id/fields replaces the description, and leaves it when absent", async () => {
      await patch(`/${USER}/fields`, { description: "new text" }).expect(200);
      expect(prisma.todo.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { description: "new text" } }),
      );
      await patch(`/${USER}/fields`, { title: "t", dueDate: null }).expect(200);
      expect(prisma.todo.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { title: "t", dueDate: null } }),
      );
    });

    it("PATCH /:id still clears the description with null (web app)", async () => {
      await patch(`/${USER}`, { description: null }).expect(200);
      expect(prisma.todo.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { description: null } }),
      );
    });

    it("POST /:id/description/clear clears it, again when already empty (200)", async () => {
      for (let i = 0; i < 2; i++) {
        await request(app.getHttpServer())
          .post(`/${USER}/description/clear`)
          .set(IDENTITY)
          .expect(200);
        expect(prisma.todo.update).toHaveBeenLastCalledWith(
          expect.objectContaining({ data: { description: null } }),
        );
      }
    });

    it("POST /:id/description/clear 404s someone else's todo and writes nothing", async () => {
      prisma.todo.findUnique.mockResolvedValue(
        todoRow({ ownerUserId: "someone-else" }) as never,
      );
      await request(app.getHttpServer())
        .post(`/${USER}/description/clear`)
        .set(IDENTITY)
        .expect(404);
      expect(prisma.todo.update).not.toHaveBeenCalled();
    });
  });

  it("serves /health without auth", async () => {
    await request(app.getHttpServer())
      .get("/health")
      .expect(200, { status: "ok" });
  });

  it("401s without identity headers, as a Problem Details body", async () => {
    const res = await request(app.getHttpServer())
      .get("/")
      .set("X-Forwarded-Prefix", "/api/todos")
      .expect(401)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body).toEqual({
      type: "about:blank",
      title: "Unauthorized",
      status: 401,
      detail: "Missing access token",
      instance: "/api/todos/",
    });
  });

  it("404s someone else's todo as a Problem Details body", async () => {
    prisma.todo.findUnique.mockResolvedValue(
      todoRow({ ownerUserId: "someone-else" }) as never,
    );
    const res = await request(app.getHttpServer())
      .get(`/${USER}`)
      .set(IDENTITY)
      .expect(404)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 404, title: "Not Found" });
  });

  it("400s a full datetime for a date-only field, naming the field", async () => {
    const res = await request(app.getHttpServer())
      .post("/")
      .set(IDENTITY)
      .send({ title: "x", dueDate: "2026-07-06T12:00:00Z" })
      .expect(400)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body.errors).toEqual([
      { field: "dueDate", message: expect.any(String) },
    ]);
    expect(res.body.detail).toBe(res.body.errors[0].message);
  });

  describe("POST /batch-delete", () => {
    const id = (n: number) =>
      `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

    beforeEach(() => {
      prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
        fn(prisma)) as never);
    });

    it("deletes the listed todos (204)", async () => {
      prisma.todo.findMany.mockResolvedValue([
        { id: id(1) },
        { id: id(2) },
      ] as never);
      await request(app.getHttpServer())
        .post("/batch-delete")
        .set(IDENTITY)
        .send({ ids: [id(1), id(2)] })
        .expect(204);
    });

    it("404s and deletes nothing when one id isn't the caller's", async () => {
      prisma.todo.deleteMany.mockClear();
      prisma.todo.findMany.mockResolvedValue([{ id: id(1) }] as never);
      await request(app.getHttpServer())
        .post("/batch-delete")
        .set(IDENTITY)
        .send({ ids: [id(1), id(2)] })
        .expect(404);
      expect(prisma.todo.deleteMany).not.toHaveBeenCalled();
    });

    it.each([
      [
        "more than 20 ids",
        { ids: Array.from({ length: 21 }, (_, n) => id(n)) },
      ],
      ["no ids", { ids: [] }],
      ["duplicate ids", { ids: [id(1), id(1)] }],
      ["a non-uuid", { ids: ["nope"] }],
      ["unknown fields", { ids: [id(1)], all: true }],
    ])("400s %s", async (_label, body) => {
      await request(app.getHttpServer())
        .post("/batch-delete")
        .set(IDENTITY)
        .send(body)
        .expect(400);
    });
  });

  describe("labels and recurring todos for the AI connector", () => {
    const ID = "22222222-2222-4222-8222-222222222222";

    it.each([
      ["get", "/labels/not-a-uuid"],
      ["patch", "/labels/not-a-uuid"],
      ["delete", "/labels/not-a-uuid"],
      ["get", "/recurring/not-a-uuid"],
      ["patch", "/recurring/not-a-uuid"],
      ["post", "/recurring/not-a-uuid/pause"],
      ["delete", "/recurring/not-a-uuid"],
    ])("answers %s %s with a 404 before any lookup", async (method, path) => {
      prisma.label.findUnique.mockClear();
      prisma.recurringTodo.findUnique.mockClear();
      await request(app.getHttpServer())
        [method as "get"](path)
        .set(IDENTITY)
        .send(method === "patch" ? {} : undefined)
        .expect(404);
      expect(prisma.label.findUnique).not.toHaveBeenCalled();
      expect(prisma.recurringTodo.findUnique).not.toHaveBeenCalled();
    });

    it("GET /labels/:id returns the label with its todo counts", async () => {
      prisma.label.findUnique.mockResolvedValue({
        id: ID,
        ownerUserId: USER,
        name: "Garden",
        color: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { todos: 2, recurringTodos: 0 },
      } as never);
      const res = await request(app.getHttpServer())
        .get(`/labels/${ID}`)
        .set(IDENTITY)
        .expect(200);
      expect(res.body).toMatchObject({
        name: "Garden",
        todoCount: 2,
        recurringTodoCount: 0,
      });
    });

    it("POST /labels takes a name and a #RRGGBB color, and 400s null or a bad color", async () => {
      prisma.label.create.mockResolvedValue({ id: ID } as never);
      await request(app.getHttpServer())
        .post("/labels")
        .set(IDENTITY)
        .send({ name: "Garden", color: "#22c55e" })
        .expect(201);
      for (const body of [
        { name: "Garden", color: null },
        { name: "Garden", color: "green" },
        { name: "" },
      ]) {
        await request(app.getHttpServer())
          .post("/labels")
          .set(IDENTITY)
          .send(body)
          .expect(400);
      }
    });

    it("PATCH /labels/:id 400s a null name but accepts a null color", async () => {
      prisma.label.findUnique.mockResolvedValue({
        id: ID,
        ownerUserId: USER,
        name: "Garden",
        color: "#22c55e",
      } as never);
      prisma.label.update.mockResolvedValue({ id: ID } as never);
      await request(app.getHttpServer())
        .patch(`/labels/${ID}`)
        .set(IDENTITY)
        .send({ name: null })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/labels/${ID}`)
        .set(IDENTITY)
        .send({ color: null })
        .expect(200);
    });

    it("POST /recurring/:id/pause deactivates the template (200)", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue({
        id: ID,
        ownerUserId: USER,
        title: "Gym",
        frequency: "WEEKLY",
        interval: 1,
        byWeekday: "1",
        dayOfMonth: null,
        startDate: new Date("2026-12-07T00:00:00.000Z"),
        endDate: null,
        active: true,
        labels: [],
      } as never);
      prisma.$transaction.mockResolvedValueOnce([] as never);
      prisma.recurringTodo.update.mockClear();
      await request(app.getHttpServer())
        .post(`/recurring/${ID}/pause`)
        .set(IDENTITY)
        .expect(200);
      expect(prisma.recurringTodo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { active: false, lastMaterializedDate: null },
        }),
      );
    });

    it("POST /recurring validates the rule: WEEKLY without weekdays, a bad weekday, null fields", async () => {
      prisma.recurringTodo.create.mockClear();
      const base = {
        title: "Trash",
        frequency: "WEEKLY",
        startDate: "2026-12-07",
      };
      for (const body of [
        { ...base },
        { ...base, byWeekday: [7] },
        { ...base, byWeekday: [1], interval: 0 },
        { ...base, byWeekday: [1], interval: null },
        { ...base, byWeekday: [1], priority: 5 },
        { ...base, byWeekday: [1], startDate: "monday" },
        { ...base, frequency: "YEARLY", byWeekday: [1] },
      ]) {
        await request(app.getHttpServer())
          .post("/recurring")
          .set(IDENTITY)
          .send(body)
          .expect(400);
      }
      expect(prisma.recurringTodo.create).not.toHaveBeenCalled();
    });
  });

  it("creates a todo with a valid YYYY-MM-DD dueDate", async () => {
    prisma.todo.create.mockResolvedValue(
      todoRow({ dueDate: new Date("2026-07-06T00:00:00.000Z") }) as never,
    );
    await request(app.getHttpServer())
      .post("/")
      .set(IDENTITY)
      .send({ title: "x", dueDate: "2026-07-06" })
      .expect(201);
  });
});

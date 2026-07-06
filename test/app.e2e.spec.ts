import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import request = require("supertest");
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";

const USER = "11111111-1111-1111-1111-111111111111";
const IDENTITY = {
  "x-auth-request-user": USER,
  "x-auth-request-email": "u@example.com",
  "x-auth-request-preferred-username": "u",
  "x-auth-request-groups": "[]",
};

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
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves the todos list at the stripped root (/api/todos → /)", async () => {
    prisma.todo.findMany.mockResolvedValue([]);
    await request(app.getHttpServer()).get("/").set(IDENTITY).expect(200);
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

  it("routes a UUID path to the todo :id handler", async () => {
    prisma.todo.findUnique.mockResolvedValue(todoRow() as never);
    await request(app.getHttpServer())
      .get(`/${USER}`)
      .set(IDENTITY)
      .expect(200);
  });

  it("serves /health without auth", async () => {
    await request(app.getHttpServer())
      .get("/health")
      .expect(200, { status: "ok" });
  });

  it("401s without identity headers", async () => {
    await request(app.getHttpServer()).get("/").expect(401);
  });

  it("400s a full datetime for a date-only field", async () => {
    await request(app.getHttpServer())
      .post("/")
      .set(IDENTITY)
      .send({ title: "x", dueDate: "2026-07-06T12:00:00Z" })
      .expect(400);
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

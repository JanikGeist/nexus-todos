import request = require("supertest");
import { ALICE, startApp, type IntegrationApp } from "./harness";

/**
 * Safe retries (TKT-175) on a real MySQL: completing a done todo and reopening
 * an open one change nothing, and parallel completes do the work once.
 */
describe("retried complete / uncomplete (real MySQL)", () => {
  let it_: IntegrationApp;
  const post = (path: string) =>
    request(it_.app.getHttpServer()).post(path).set(it_.as(ALICE));
  const pushes = () =>
    it_.prisma.outboxMessage.count({
      where: { routingKey: "notifications.send" },
    });

  beforeAll(async () => {
    it_ = await startApp();
  });

  afterAll(async () => {
    await it_.close();
  });

  it("completing twice keeps the first completedAt and sends one push", async () => {
    const todo = await it_.prisma.todo.create({
      data: { ownerUserId: ALICE, title: "once", dueDate: new Date() },
    });
    const before = await pushes();

    const first = await post(`/${todo.id}/complete`).expect(201);
    await new Promise((r) => setTimeout(r, 1100));
    const second = await post(`/${todo.id}/complete`).expect(201);

    expect(first.body.status).toBe("DONE");
    expect(second.body.completedAt).toBe(first.body.completedAt);
    expect(await pushes()).toBe(before + 1);
  });

  it("parallel completes send one push", async () => {
    const todo = await it_.prisma.todo.create({
      data: { ownerUserId: ALICE, title: "race", dueDate: new Date() },
    });
    const before = await pushes();

    await Promise.all(
      [1, 2, 3].map(() => post(`/${todo.id}/complete`).expect(201)),
    );

    expect(await pushes()).toBe(before + 1);
  });

  it("uncompleting an open todo changes nothing", async () => {
    const todo = await it_.prisma.todo.create({
      data: { ownerUserId: ALICE, title: "open" },
    });
    const res = await post(`/${todo.id}/uncomplete`).expect(201);
    expect(res.body.status).toBe("OPEN");
    expect(res.body.completedAt).toBeNull();
  });
});

import request = require("supertest");
import { MaterializerService } from "../../src/scheduler/materializer.service";
import { ALICE, startApp, type IntegrationApp } from "./harness";

describe("recurring todo materializer (real MySQL)", () => {
  let it_: IntegrationApp;
  const http = () => request(it_.app.getHttpServer());

  beforeAll(async () => {
    it_ = await startApp();
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it("materializes the window with labels once, however often it runs", async () => {
    const label = await http()
      .post("/labels")
      .set(it_.as(ALICE))
      .send({ name: "daily" })
      .expect(201);
    const today = new Date().toISOString().slice(0, 10);
    const template = await http()
      .post("/recurring")
      .set(it_.as(ALICE))
      .send({
        title: "stretch",
        frequency: "DAILY",
        startDate: today,
        labelIds: [label.body.id],
      })
      .expect(201);
    const id = template.body.id as string;
    const instances = () =>
      it_.prisma.todo.findMany({
        where: { recurringTodoId: id },
        include: { labels: true },
        orderBy: { dueDate: "asc" },
      });

    // Created with the template: today plus the 14-day window.
    const first = await instances();
    expect(first).toHaveLength(15);
    expect(first.every((t) => t.labels.length === 1)).toBe(true);
    expect(first[0]!.labels[0]!.labelId).toBe(label.body.id);

    const materializer = it_.app.get(MaterializerService);
    await expect(materializer.materialize()).resolves.toBe(0);

    // Even without a watermark, the days that have an instance are skipped,
    // also when two runs overlap.
    await it_.prisma.recurringTodo.update({
      where: { id },
      data: { lastMaterializedDate: null },
    });
    const runs = await Promise.all([
      materializer.materializeForTemplate(id),
      materializer.materializeForTemplate(id),
    ]);
    expect(runs).toEqual([0, 0]);
    const again = await instances();
    expect(again.map((t) => t.id)).toEqual(first.map((t) => t.id));
    expect(again.every((t) => t.labels.length === 1)).toBe(true);
  });

  it("fills in a day whose instance is missing, with its labels", async () => {
    const template = await it_.prisma.recurringTodo.findFirstOrThrow({
      where: { ownerUserId: ALICE },
    });
    const victim = await it_.prisma.todo.findFirstOrThrow({
      where: { recurringTodoId: template.id },
      orderBy: { dueDate: "desc" },
    });
    await it_.prisma.todo.delete({ where: { id: victim.id } });
    await it_.prisma.recurringTodo.update({
      where: { id: template.id },
      data: { lastMaterializedDate: null },
    });

    await expect(
      it_.app.get(MaterializerService).materializeForTemplate(template.id),
    ).resolves.toBe(1);

    const refilled = await it_.prisma.todo.findFirstOrThrow({
      where: { recurringTodoId: template.id, dueDate: victim.dueDate },
      include: { labels: true },
    });
    expect(refilled.id).not.toBe(victim.id);
    expect(refilled.labels).toHaveLength(1);
  });
});

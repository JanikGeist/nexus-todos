import request = require("supertest");
import {
  COMMANDS_EXCHANGE,
  createEnvelope,
  EVENTS_EXCHANGE,
} from "@janikgeist/nexus-messaging";
import { ReminderService } from "../../src/scheduler/reminder.service";
import { USER_DELETED } from "../../src/users/user-cleanup.consumer";
import {
  ALICE,
  BOB,
  eventually,
  startApp,
  type IntegrationApp,
} from "./harness";

describe("messaging (real RabbitMQ)", () => {
  let it_: IntegrationApp;
  const http = () => request(it_.app.getHttpServer());
  const owned = (ownerUserId: string) =>
    Promise.all([
      it_.prisma.todo.count({ where: { ownerUserId } }),
      it_.prisma.label.count({ where: { ownerUserId } }),
      it_.prisma.recurringTodo.count({ where: { ownerUserId } }),
    ]);

  beforeAll(async () => {
    it_ = await startApp();
    // The consumer declares its queues once the broker connection is up.
    await eventually(() => it_.broker.messageCount("todos.user-cleanup"));
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it("removes everything of a user nexus-user deleted, and nobody else's", async () => {
    for (const user of [ALICE, BOB]) {
      const label = await http()
        .post("/labels")
        .set(it_.as(user))
        .send({ name: "l" })
        .expect(201);
      await http()
        .post("/")
        .set(it_.as(user))
        .send({ title: "t", labelIds: [label.body.id] })
        .expect(201);
      await http()
        .post("/recurring")
        .set(it_.as(user))
        .send({ title: "r", frequency: "DAILY", startDate: "2026-10-20" })
        .expect(201);
    }

    // The recurring templates materialize todos of their own, so compare
    // Bob's rows before and after instead of counting them.
    const bobBefore = await owned(BOB);
    expect(bobBefore.every((count) => count > 0)).toBe(true);

    await it_.broker.publishAs(
      "user",
      EVENTS_EXCHANGE,
      USER_DELETED,
      createEnvelope(USER_DELETED, { userId: ALICE }, "nexus-user"),
    );

    await eventually(async () => {
      expect(await owned(ALICE)).toEqual([0, 0, 0]);
    });
    expect(await owned(BOB)).toEqual(bobBefore);
  });

  it("parks a malformed user.user.deleted in todos.user-cleanup.dlq", async () => {
    const bobBefore = await owned(BOB);
    await it_.broker.publishAs(
      "user",
      EVENTS_EXCHANGE,
      USER_DELETED,
      createEnvelope(USER_DELETED, {}, "nexus-user"),
    );
    await eventually(async () => {
      expect(await it_.broker.messageCount("todos.user-cleanup.dlq")).toBe(1);
    });
    expect(await owned(BOB)).toEqual(bobBefore);
  });

  it("sends the morning reminder as notifications.send, through the outbox", async () => {
    const probe = await it_.broker.probe(
      COMMANDS_EXCHANGE,
      "notifications.send",
    );
    await http()
      .post("/")
      .set(it_.as(BOB))
      .send({ title: "due", dueDate: "2026-10-20" })
      .expect(201);

    const now = new Date("2026-10-20T05:00:00Z");
    await expect(it_.app.get(ReminderService).sendReminders(now)).resolves.toBe(
      1,
    );

    const message = await probe.next(10_000);
    expect(message).toMatchObject({
      routingKey: "notifications.send",
      userId: "todos",
      body: {
        type: "notifications.send",
        source: "nexus-todos",
        data: { recipientType: "user", recipientUserId: BOB },
      },
    });
    expect(message.messageId).toBe((message.body as { id: string }).id);
  });
});

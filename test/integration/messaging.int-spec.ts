import request = require("supertest");
import {
  COMMANDS_EXCHANGE,
  createEnvelope,
  EVENTS_EXCHANGE,
  MessagePublisher,
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_STORE,
  OutboxService,
  type OutboxStore,
} from "@nexusofconstructs/messaging";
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

  it("sends the morning reminder once when it runs twice at the same time", async () => {
    await http()
      .post("/")
      .set(it_.as(ALICE))
      .send({ title: "due", dueDate: "2026-10-21" })
      .expect(201);
    const recipients = new Set(
      (
        await it_.prisma.todo.findMany({
          where: { status: "OPEN", dueDate: { lte: new Date("2026-10-21") } },
          select: { ownerUserId: true },
        })
      ).map((t) => t.ownerUserId),
    );
    const probe = await it_.broker.probe(
      COMMANDS_EXCHANGE,
      "notifications.send",
    );

    const reminders = it_.app.get(ReminderService);
    const now = new Date("2026-10-21T05:00:00Z");
    const runs = await Promise.all([
      reminders.sendReminders(now),
      reminders.sendReminders(now),
    ]);
    expect(runs.sort()).toEqual([0, recipients.size]);
    await expect(reminders.sendReminders(now)).resolves.toBe(0);

    const received = new Set<unknown>();
    for (let i = 0; i < recipients.size; i += 1) {
      const message = await probe.next(10_000);
      received.add(
        (message.body as { data: { recipientUserId: string } }).data
          .recipientUserId,
      );
    }
    await probe.expectNone(1_500);
    expect(received).toEqual(recipients);
    await probe.close();
  });

  describe("hardening", () => {
    const today = () => new Date().toISOString().slice(0, 10);
    const outbox = () => it_.app.get(OutboxService);
    const row = (id: string) =>
      it_.prisma.outboxMessage.findUniqueOrThrow({ where: { id } });

    afterEach(() => jest.restoreAllMocks());

    it("stores the due-today push with the todo, or neither", async () => {
      const probe = await it_.broker.probe(
        COMMANDS_EXCHANGE,
        "notifications.send",
      );
      const before = await it_.prisma.todo.count({
        where: { ownerUserId: BOB },
      });
      jest
        .spyOn(outbox(), "enqueueCommand")
        .mockRejectedValueOnce(new Error("outbox insert failed"));

      await http()
        .post("/")
        .set(it_.as(BOB))
        .send({ title: "rolled back", dueDate: today() })
        .expect(500);
      expect(await it_.prisma.todo.count({ where: { ownerUserId: BOB } })).toBe(
        before,
      );

      await http()
        .post("/")
        .set(it_.as(BOB))
        .send({ title: "kept", dueDate: today() })
        .expect(201);
      const message = await probe.next(10_000);
      expect(message.body).toMatchObject({
        data: { message: { title: "Todo due today" } },
      });
      await probe.close();
    });

    it("parks a command nobody consumes after 5 attempts while the rest flows", async () => {
      const probe = await it_.broker.probe(
        COMMANDS_EXCHANGE,
        "notifications.send",
      );
      // An old row, as one that waited out a broker outage would be.
      const lost = await it_.prisma.$transaction(async (tx) => {
        const envelope = await outbox().enqueueCommand(
          "nobody.listens",
          {},
          { tx },
        );
        await tx.outboxMessage.update({
          where: { id: envelope.id },
          data: { createdAt: new Date(Date.now() - 3_600_000) },
        });
        return envelope;
      });
      await eventually(async () => {
        expect((await row(lost.id)).attempts).toBe(1);
      });
      const next = await outbox().enqueueCommand("notifications.send", {
        recipientType: "user",
      });
      await expect(probe.next(10_000)).resolves.toMatchObject({
        messageId: next.id,
      });

      // Retried 4 s after its last attempt, however old it is.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect((await row(lost.id)).attempts).toBe(1);

      // Make every retry due at once by moving the last attempt back.
      await eventually(async () => {
        await it_.prisma.outboxMessage.updateMany({
          where: { id: lost.id, attempts: { lt: OUTBOX_MAX_ATTEMPTS } },
          data: { lastAttemptAt: new Date(Date.now() - 3_600_000) },
        });
        expect((await row(lost.id)).attempts).toBe(OUTBOX_MAX_ATTEMPTS);
      }, 20_000);
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      const parked = await row(lost.id);
      expect(parked).toMatchObject({
        attempts: OUTBOX_MAX_ATTEMPTS,
        sentAt: null,
        lastError: expect.stringContaining("no queue is bound"),
      });
      await probe.close();
    });

    it("publishes every row once when two relays run at the same time", async () => {
      const probe = await it_.broker.probe(
        COMMANDS_EXCHANGE,
        "notifications.send",
      );
      const second = new OutboxService(
        it_.app.get(MessagePublisher),
        it_.app.get<OutboxStore>(OUTBOX_STORE),
      );
      // Written in one transaction, so no relay sees them before both run.
      const ids = await it_.prisma.$transaction(async (tx) => {
        const sent: string[] = [];
        for (let i = 0; i < 80; i += 1) {
          const envelope = await outbox().enqueueCommand(
            "notifications.send",
            { n: i },
            { tx },
          );
          sent.push(envelope.id);
        }
        return sent;
      });

      await Promise.all([outbox().flush(), second.flush(), outbox().flush()]);

      const received: string[] = [];
      for (let i = 0; i < ids.length; i += 1) {
        received.push((await probe.next(10_000)).messageId ?? "");
      }
      await probe.expectNone(1_000);
      expect(new Set(received)).toEqual(new Set(ids));
      await probe.close();
    });

    it("skips a message whose id is already recorded for the queue", async () => {
      await http()
        .post("/")
        .set(it_.as(BOB))
        .send({ title: "survives" })
        .expect(201);
      const bobBefore = await owned(BOB);
      const handled = createEnvelope(
        USER_DELETED,
        { userId: BOB },
        "nexus-user",
      );
      await it_.prisma.processedMessage.create({
        data: { messageId: handled.id, consumer: "todos.user-cleanup" },
      });
      const marker = createEnvelope(
        USER_DELETED,
        { userId: ALICE },
        "nexus-user",
      );

      await it_.broker.publishAs(
        "user",
        EVENTS_EXCHANGE,
        USER_DELETED,
        handled,
      );
      await it_.broker.publishAs("user", EVENTS_EXCHANGE, USER_DELETED, marker);

      await eventually(async () => {
        await it_.prisma.processedMessage.findUniqueOrThrow({
          where: {
            messageId_consumer: {
              messageId: marker.id,
              consumer: "todos.user-cleanup",
            },
          },
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await owned(BOB)).toEqual(bobBefore);
    });

    it("handles two deliveries of one message once", async () => {
      const dlqBefore = await it_.broker.messageCount("todos.user-cleanup.dlq");
      const envelope = createEnvelope(
        USER_DELETED,
        { userId: ALICE },
        "nexus-user",
      );

      await Promise.all([
        it_.broker.publishAs("user", EVENTS_EXCHANGE, USER_DELETED, envelope),
        it_.broker.publishAs("user", EVENTS_EXCHANGE, USER_DELETED, envelope),
      ]);

      await eventually(async () => {
        expect(
          await it_.prisma.processedMessage.count({
            where: { messageId: envelope.id },
          }),
        ).toBe(1);
        expect(await it_.broker.messageCount("todos.user-cleanup")).toBe(0);
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await it_.broker.messageCount("todos.user-cleanup.dlq")).toBe(
        dlqBefore,
      );
    });
  });
});

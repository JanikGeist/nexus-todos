import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { Prisma } from "@prisma/client";
import { ReminderService } from "../../src/scheduler/reminder.service";
import {
  NotificationsClient,
  type OutgoingNotification,
} from "../../src/notifications/notifications.client";
import { PrismaService } from "../../src/prisma/prisma.service";

describe("ReminderService", () => {
  let service: ReminderService;
  let prisma: DeepMockProxy<PrismaService>;
  let notifications: DeepMockProxy<NotificationsClient>;
  const now = new Date("2026-07-06T06:00:00Z");
  const today = new Date("2026-07-06T00:00:00Z");
  const yesterday = new Date("2026-07-05T00:00:00Z");

  const pushes = (): OutgoingNotification[] =>
    notifications.sendMany.mock.calls[0]![0];

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    notifications = mockDeep<NotificationsClient>();
    // The run's transaction is the mock itself.
    (prisma.$transaction as jest.Mock).mockImplementation(
      (fn: (tx: unknown) => unknown) => fn(prisma),
    );
    notifications.sendMany.mockImplementation((list) =>
      Promise.resolve(list.length),
    );
    service = new ReminderService(prisma, notifications);
  });

  it("splits due-today vs overdue in the title and itemizes todos in the body", async () => {
    (prisma.todo.findMany as jest.Mock).mockResolvedValue([
      {
        ownerUserId: "u1",
        title: "Submit report",
        dueDate: yesterday,
        priority: 2,
      },
      { ownerUserId: "u1", title: "Water plants", dueDate: today, priority: 2 },
      { ownerUserId: "u2", title: "Call dentist", dueDate: today, priority: 3 },
    ] as never);

    const sent = await service.sendReminders(now);

    expect(sent).toBe(2);
    expect(notifications.sendMany).toHaveBeenCalledTimes(1);
    expect(notifications.sendMany.mock.calls[0]![1]).toBe(prisma);

    const u1 = pushes().find((p) => p.recipientUserId === "u1")!;
    expect(u1.title).toBe("1 due today · 1 overdue");
    expect(u1.body).toContain("Water plants");
    expect(u1.body).toContain("Submit report (1d overdue)");
    expect(u1.channels).toEqual(["browser", "ntfy"]);
    expect(u1.data).toEqual({ dueToday: 1, overdue: 1 });
    expect(u1.channelOverrides?.ntfy).toEqual({
      tags: ["warning"],
      priority: 4,
    });

    const u2 = pushes().find((p) => p.recipientUserId === "u2")!;
    expect(u2.title).toBe("1 todo due today");
    expect(u2.body).toContain("Call dentist");
    expect(u2.channelOverrides?.ntfy).toEqual({ tags: ["memo"], priority: 3 });
  });

  it("only queries open todos due today or earlier", async () => {
    (prisma.todo.findMany as jest.Mock).mockResolvedValue([] as never);

    await service.sendReminders(now);

    expect(prisma.todo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "OPEN", dueDate: { not: null, lte: today } },
      }),
    );
  });

  it("marks the day as sent in the same transaction as the pushes", async () => {
    (prisma.todo.findMany as jest.Mock).mockResolvedValue([] as never);

    await service.sendReminders(now);

    expect(prisma.reminderRun.create).toHaveBeenCalledWith({
      data: { day: today },
    });
  });

  it("sends nothing when the day was already sent", async () => {
    prisma.reminderRun.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "test",
      }),
    );

    await expect(service.sendReminders(now)).resolves.toBe(0);
    expect(prisma.todo.findMany).not.toHaveBeenCalled();
    expect(notifications.sendMany).not.toHaveBeenCalled();
  });

  it("fails the run, and leaves the day free, when the pushes can't be stored", async () => {
    (prisma.todo.findMany as jest.Mock).mockResolvedValue([
      { ownerUserId: "u1", title: "A", dueDate: today, priority: 2 },
    ] as never);
    notifications.sendMany.mockRejectedValue(new Error("db down"));

    await expect(service.sendReminders(now)).rejects.toThrow("db down");
  });
});

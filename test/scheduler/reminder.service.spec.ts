import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { ReminderService } from "../../src/scheduler/reminder.service";
import { NotificationsClient } from "../../src/notifications/notifications.client";
import { PrismaService } from "../../src/prisma/prisma.service";

describe("ReminderService", () => {
  let service: ReminderService;
  let prisma: DeepMockProxy<PrismaService>;
  let notifications: DeepMockProxy<NotificationsClient>;
  const now = new Date("2026-07-06T06:00:00Z");
  const today = new Date("2026-07-06T00:00:00Z");
  const yesterday = new Date("2026-07-05T00:00:00Z");

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    notifications = mockDeep<NotificationsClient>();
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

    const u1 = notifications.send.mock.calls.find(
      (c) => c[0].recipientUserId === "u1",
    )![0];
    expect(u1.title).toBe("1 due today · 1 overdue");
    expect(u1.body).toContain("Water plants");
    expect(u1.body).toContain("Submit report (1d overdue)");
    expect(u1.channels).toEqual(["browser", "ntfy"]);
    expect(u1.data).toEqual({ dueToday: 1, overdue: 1 });
    expect(u1.channelOverrides?.ntfy).toEqual({
      tags: ["warning"],
      priority: 4,
    });

    const u2 = notifications.send.mock.calls.find(
      (c) => c[0].recipientUserId === "u2",
    )![0];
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

  it("continues sending after one user fails", async () => {
    (prisma.todo.findMany as jest.Mock).mockResolvedValue([
      { ownerUserId: "u1", title: "A", dueDate: today, priority: 2 },
      { ownerUserId: "u2", title: "B", dueDate: today, priority: 2 },
    ] as never);
    notifications.send.mockRejectedValueOnce(new Error("push failed"));

    const sent = await service.sendReminders(now);

    expect(sent).toBe(1);
    expect(notifications.send).toHaveBeenCalledTimes(2);
  });
});

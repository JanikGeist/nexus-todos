import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { ReminderService } from "../../src/scheduler/reminder.service";
import { NotificationsClient } from "../../src/scheduler/notifications.client";
import { PrismaService } from "../../src/prisma/prisma.service";

describe("ReminderService", () => {
  let service: ReminderService;
  let prisma: DeepMockProxy<PrismaService>;
  let notifications: DeepMockProxy<NotificationsClient>;
  const now = new Date("2026-07-06T06:00:00Z");

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    notifications = mockDeep<NotificationsClient>();
    service = new ReminderService(prisma, notifications);
  });

  it("sends one reminder per user with a due/overdue count", async () => {
    (prisma.todo.groupBy as jest.Mock).mockResolvedValue([
      { ownerUserId: "u1", _count: { _all: 2 } },
      { ownerUserId: "u2", _count: { _all: 1 } },
    ] as never);

    const sent = await service.sendReminders(now);

    expect(sent).toBe(2);
    expect(notifications.sendReminder).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: "u1",
        count: 2,
        body: "You have 2 open todos due or overdue.",
      }),
    );
    expect(notifications.sendReminder).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: "u2",
        count: 1,
        body: "You have 1 open todo due or overdue.",
      }),
    );
  });

  it("only counts open todos due today or earlier", async () => {
    (prisma.todo.groupBy as jest.Mock).mockResolvedValue([] as never);

    await service.sendReminders(now);

    expect(prisma.todo.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["ownerUserId"],
        where: expect.objectContaining({
          status: "OPEN",
          dueDate: { not: null, lte: new Date("2026-07-06T00:00:00Z") },
        }),
      }),
    );
  });

  it("continues sending after one user fails", async () => {
    (prisma.todo.groupBy as jest.Mock).mockResolvedValue([
      { ownerUserId: "u1", _count: { _all: 1 } },
      { ownerUserId: "u2", _count: { _all: 1 } },
    ] as never);
    notifications.sendReminder.mockRejectedValueOnce(new Error("push failed"));

    const sent = await service.sendReminders(now);

    expect(sent).toBe(1);
    expect(notifications.sendReminder).toHaveBeenCalledTimes(2);
  });
});

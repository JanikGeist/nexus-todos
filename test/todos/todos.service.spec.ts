import { BadRequestException, NotFoundException } from "@nestjs/common";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { TodosService } from "../../src/todos/todos.service";
import { LabelsService } from "../../src/labels/labels.service";
import { PrismaService } from "../../src/prisma/prisma.service";
import { NotificationsClient } from "../../src/notifications/notifications.client";
import {
  berlinDayEnd,
  berlinDayStart,
  toDateOnly,
  todayUtc,
} from "../../src/common/date";

function makeTodoRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "todo-1",
    ownerUserId: "user-1",
    title: "Water plants",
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

describe("TodosService", () => {
  let service: TodosService;
  let prisma: DeepMockProxy<PrismaService>;
  let labels: DeepMockProxy<LabelsService>;
  let notifications: DeepMockProxy<NotificationsClient>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    labels = mockDeep<LabelsService>();
    notifications = mockDeep<NotificationsClient>();
    notifications.send.mockResolvedValue(undefined);
    // Interactive transactions run on the same mock.
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    service = new TodosService(prisma, labels, notifications);
  });

  describe("create", () => {
    it("validates labels, converts dueDate, and flattens labels in the result", async () => {
      labels.assertOwnedLabels.mockResolvedValue(["l-1"]);
      const labelObj = { id: "l-1", name: "Home" };
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({
          dueDate: toDateOnly("2026-07-06"),
          labels: [{ todoId: "todo-1", labelId: "l-1", label: labelObj }],
        }) as never,
      );

      const result = await service.create("user-1", {
        title: "Water plants",
        dueDate: "2026-07-06",
        labelIds: ["l-1"],
      });

      expect(labels.assertOwnedLabels).toHaveBeenCalledWith("user-1", ["l-1"]);
      const arg = prisma.todo.create.mock.calls[0]![0] as {
        data: { dueDate: Date; labels: { create: { labelId: string }[] } };
      };
      expect(arg.data.dueDate).toEqual(toDateOnly("2026-07-06"));
      expect(arg.data.labels.create).toEqual([{ labelId: "l-1" }]);
      expect(result.labels).toEqual([labelObj]);
    });

    it("sends a same-day push when the new todo is due today", async () => {
      labels.assertOwnedLabels.mockResolvedValue([]);
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({ title: "Water plants", dueDate: todayUtc() }) as never,
      );

      await service.create("user-1", { title: "Water plants" });

      expect(notifications.send).toHaveBeenCalledTimes(1);
      const arg = notifications.send.mock.calls[0]![0];
      expect(arg.recipientUserId).toBe("user-1");
      expect(arg.channels).toEqual(["browser", "ntfy"]);
      expect(arg.title).toBe("Todo due today");
      expect(arg.body).toContain("Water plants");
      // Stored in the creating transaction.
      expect(notifications.send.mock.calls[0]![1]).toBe(prisma);
    });

    it("fails the creation when the push cannot be stored with it", async () => {
      labels.assertOwnedLabels.mockResolvedValue([]);
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({ dueDate: todayUtc() }) as never,
      );
      notifications.send.mockRejectedValue(new Error("outbox insert failed"));

      await expect(service.create("user-1", { title: "x" })).rejects.toThrow(
        "outbox insert failed",
      );
    });

    it("annotates the push body with priority for high-priority todos", async () => {
      labels.assertOwnedLabels.mockResolvedValue([]);
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({ dueDate: todayUtc(), priority: 4 }) as never,
      );

      await service.create("user-1", { title: "x" });

      expect(notifications.send.mock.calls[0]![0].body).toContain("Urgent");
    });

    it("does not notify when the todo has no due date", async () => {
      labels.assertOwnedLabels.mockResolvedValue([]);
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({ dueDate: null }) as never,
      );

      await service.create("user-1", { title: "x" });

      expect(notifications.send).not.toHaveBeenCalled();
    });

    it("does not notify when the todo is due on a future day", async () => {
      labels.assertOwnedLabels.mockResolvedValue([]);
      const tomorrow = new Date(todayUtc().getTime() + 86_400_000);
      prisma.todo.create.mockResolvedValue(
        makeTodoRow({ dueDate: tomorrow }) as never,
      );

      await service.create("user-1", { title: "x" });

      expect(notifications.send).not.toHaveBeenCalled();
    });
  });

  describe("list", () => {
    it("filters by exact day", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { day: "2026-07-06" });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ownerUserId: "user-1",
            dueDate: toDateOnly("2026-07-06"),
          }),
        }),
      );
    });

    it("filters by date range and label", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", {
        from: "2026-07-01",
        to: "2026-07-31",
        labelId: "l-9",
      });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            dueDate: {
              gte: toDateOnly("2026-07-01"),
              lte: toDateOnly("2026-07-31"),
            },
            labels: { some: { labelId: "l-9" } },
          }),
        }),
      );
    });

    it("searches title and description with q, trimmed, within the caller's todos", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { q: "  steuer " });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            ownerUserId: "user-1",
            OR: [
              { title: { contains: "steuer" } },
              { description: { contains: "steuer" } },
            ],
          },
        }),
      );
    });

    it("escapes LIKE wildcards in q so it is plain text", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { q: "50%_a\\b" });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            ownerUserId: "user-1",
            OR: [
              { title: { contains: "50\\%\\_a\\\\b" } },
              { description: { contains: "50\\%\\_a\\\\b" } },
            ],
          },
        }),
      );
    });

    it("combines q with the other filters instead of replacing them", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { q: "x", undated: true, status: "OPEN" });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ownerUserId: "user-1",
            dueDate: null,
            status: "OPEN",
            OR: expect.any(Array),
          }),
        }),
      );
    });

    it("lists the todos finished on a Berlin day, newest completion first", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", {
        completedFrom: "2026-12-31",
        completedTo: "2026-12-31",
      });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            ownerUserId: "user-1",
            status: "DONE",
            completedAt: {
              gte: berlinDayStart("2026-12-31"),
              lt: berlinDayEnd("2026-12-31"),
            },
          },
          orderBy: [{ completedAt: "desc" }, { id: "asc" }],
        }),
      );
    });

    it("accepts a completedFrom or completedTo alone, and status=DONE", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", {
        completedFrom: "2026-12-01",
        status: "DONE",
      });
      expect(prisma.todo.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            completedAt: { gte: berlinDayStart("2026-12-01") },
          }),
        }),
      );
      await service.list("user-1", { completedTo: "2026-12-01" });
      expect(prisma.todo.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            completedAt: { lt: berlinDayEnd("2026-12-01") },
          }),
        }),
      );
    });

    it.each([
      [
        "completed* with status=OPEN",
        { completedFrom: "2026-12-01", status: "OPEN" as const },
      ],
      [
        "completedFrom after completedTo",
        { completedFrom: "2026-12-02", completedTo: "2026-12-01" },
      ],
      ["day together with from", { day: "2026-12-01", from: "2026-12-01" }],
      ["day together with to", { day: "2026-12-01", to: "2026-12-02" }],
    ])("400s %s and queries nothing", async (_label, query) => {
      prisma.todo.findMany.mockClear();
      await expect(service.list("user-1", query)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.todo.findMany).not.toHaveBeenCalled();
    });

    it("lists only undated todos with undated=true", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { undated: true, status: "OPEN" });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ownerUserId: "user-1", dueDate: null, status: "OPEN" },
        }),
      );
    });

    it("lists only dated todos with undated=false", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", { undated: false });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ownerUserId: "user-1", dueDate: { not: null } },
        }),
      );
    });

    it("refuses undated=true together with a day or range", async () => {
      await expect(
        service.list("user-1", { undated: true, day: "2026-07-06" }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.todo.findMany).not.toHaveBeenCalled();
    });

    it("leaves the description out of list rows", async () => {
      prisma.todo.findMany.mockResolvedValue([]);
      await service.list("user-1", {});
      const args = prisma.todo.findMany.mock.calls[0]![0]!;
      expect(args.include).toBeUndefined();
      expect(args.select).toMatchObject({ id: true, title: true });
      expect(args.select).not.toHaveProperty("description");
      expect(args.select?.labels).toEqual({ include: { label: true } });
    });

    it("returns 50 todos and a cursor when there are more", async () => {
      const rows = Array.from({ length: 51 }, (_, i) =>
        makeTodoRow({ id: `todo-${i}` }),
      );
      prisma.todo.findMany.mockResolvedValue(rows as never);
      const page = await service.list("user-1", {});
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 51,
          orderBy: [
            { priority: "desc" },
            { dueDate: "asc" },
            { createdAt: "asc" },
            { id: "asc" },
          ],
        }),
      );
      expect(page.items).toHaveLength(50);
      expect(page.nextCursor).toBe("todo-49");
    });

    it("continues after the cursor; the last page has no cursor", async () => {
      prisma.todo.findMany.mockResolvedValue([makeTodoRow()] as never);
      const page = await service.list("user-1", {
        cursor: "todo-0",
        limit: 5,
      });
      expect(prisma.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 6,
          cursor: { id: "todo-0" },
          skip: 1,
        }),
      );
      expect(page).toEqual({
        items: [expect.objectContaining({ id: "todo-1" })],
        nextCursor: null,
      });
    });
  });

  describe("get", () => {
    it("throws NotFoundException when owned by another user", async () => {
      prisma.todo.findUnique.mockResolvedValue(
        makeTodoRow({ ownerUserId: "other" }) as never,
      );
      await expect(service.get("user-1", "todo-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("complete / uncomplete", () => {
    const doneRow = (overrides: Record<string, unknown> = {}) =>
      makeTodoRow({ status: "DONE", completedAt: new Date(), ...overrides });

    it("marks an open todo DONE with completedAt, scoped to the owner", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 1 });
      prisma.todo.findFirst.mockResolvedValue(doneRow() as never);

      const result = await service.complete("user-1", "todo-1");

      const arg = prisma.todo.updateMany.mock.calls[0]![0] as {
        where: unknown;
        data: { status: string; completedAt: Date };
      };
      expect(arg.where).toEqual({
        id: "todo-1",
        ownerUserId: "user-1",
        status: "OPEN",
      });
      expect(arg.data.status).toBe("DONE");
      expect(arg.data.completedAt).toBeInstanceOf(Date);
      expect(result.status).toBe("DONE");
    });

    it("sends a day-cleared push when completing the last due-today todo", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 1 });
      prisma.todo.findFirst.mockResolvedValue(
        doneRow({ dueDate: todayUtc() }) as never,
      );
      prisma.todo.count.mockResolvedValue(0);

      await service.complete("user-1", "todo-1");

      expect(prisma.todo.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ownerUserId: "user-1",
            status: "OPEN",
            dueDate: { not: null, lte: todayUtc() },
          }),
        }),
      );
      expect(notifications.send).toHaveBeenCalledTimes(1);
      const arg = notifications.send.mock.calls[0]![0];
      expect(arg.recipientUserId).toBe("user-1");
      expect(arg.contextKey).toBe("todos-day-cleared");
      expect(notifications.send.mock.calls[0]![1]).toBe(prisma);
    });

    it("does not send a day-cleared push when due-today todos remain", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 1 });
      prisma.todo.findFirst.mockResolvedValue(
        doneRow({ dueDate: todayUtc() }) as never,
      );
      prisma.todo.count.mockResolvedValue(2);

      await service.complete("user-1", "todo-1");

      expect(notifications.send).not.toHaveBeenCalled();
    });

    it("does not check for a cleared day when completing a future-dated todo", async () => {
      const tomorrow = new Date(todayUtc().getTime() + 86_400_000);
      prisma.todo.updateMany.mockResolvedValue({ count: 1 });
      prisma.todo.findFirst.mockResolvedValue(
        doneRow({ dueDate: tomorrow }) as never,
      );

      await service.complete("user-1", "todo-1");

      expect(prisma.todo.count).not.toHaveBeenCalled();
      expect(notifications.send).not.toHaveBeenCalled();
    });

    it("completing an already done todo returns it unchanged, without a push", async () => {
      const completedAt = new Date("2026-12-01T08:00:00Z");
      prisma.todo.updateMany.mockResolvedValue({ count: 0 });
      prisma.todo.findFirst.mockResolvedValue(
        doneRow({ dueDate: todayUtc(), completedAt }) as never,
      );

      const result = await service.complete("user-1", "todo-1");

      expect(result.status).toBe("DONE");
      expect(result.completedAt).toBe(completedAt);
      expect(prisma.todo.update).not.toHaveBeenCalled();
      expect(prisma.todo.count).not.toHaveBeenCalled();
      expect(notifications.send).not.toHaveBeenCalled();
    });

    it("the call that loses a parallel complete sends nothing", async () => {
      prisma.todo.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      prisma.todo.findFirst.mockResolvedValue(
        doneRow({ dueDate: todayUtc() }) as never,
      );
      prisma.todo.count.mockResolvedValue(0);

      await Promise.all([
        service.complete("user-1", "todo-1"),
        service.complete("user-1", "todo-1"),
      ]);

      expect(notifications.send).toHaveBeenCalledTimes(1);
    });

    it("completing someone else's todo is a 404", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 0 });
      prisma.todo.findFirst.mockResolvedValue(null);

      await expect(service.complete("user-2", "todo-1")).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.todo.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "todo-1", ownerUserId: "user-2", status: "OPEN" },
        }),
      );
      expect(notifications.send).not.toHaveBeenCalled();
    });

    it("clears completion on uncomplete of a done todo", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 1 });
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);

      const result = await service.uncomplete("user-1", "todo-1");

      expect(prisma.todo.updateMany).toHaveBeenCalledWith({
        where: { id: "todo-1", ownerUserId: "user-1", status: "DONE" },
        data: { status: "OPEN", completedAt: null },
      });
      expect(result.status).toBe("OPEN");
    });

    it("uncomplete of an open todo returns it unchanged", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 0 });
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);

      const result = await service.uncomplete("user-1", "todo-1");

      expect(result.status).toBe("OPEN");
      expect(prisma.todo.update).not.toHaveBeenCalled();
    });

    it("uncomplete of someone else's todo is a 404", async () => {
      prisma.todo.updateMany.mockResolvedValue({ count: 0 });
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);

      await expect(service.uncomplete("user-2", "todo-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("deleteMany", () => {
    beforeEach(() => {
      prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
        fn(prisma)) as never);
    });

    it("deletes all of the caller's todos in one transaction", async () => {
      prisma.todo.findMany.mockResolvedValue([
        { id: "a" },
        { id: "b" },
      ] as never);
      await service.deleteMany("user-1", ["a", "b"]);
      expect(prisma.todo.findMany).toHaveBeenCalledWith({
        where: { id: { in: ["a", "b"] }, ownerUserId: "user-1" },
        select: { id: true },
      });
      expect(prisma.todo.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ["a", "b"] }, ownerUserId: "user-1" },
      });
    });

    it("deletes none and names the missing ids when one isn't the caller's", async () => {
      prisma.todo.findMany.mockResolvedValue([{ id: "a" }] as never);
      await expect(service.deleteMany("user-1", ["a", "b"])).rejects.toThrow(
        new NotFoundException("Todos not found: b"),
      );
      expect(prisma.todo.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe("update", () => {
    it("replaces the label set when labelIds provided", async () => {
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);
      labels.assertOwnedLabels.mockResolvedValue(["l-2"]);
      prisma.todo.update.mockResolvedValue(makeTodoRow() as never);

      await service.update("user-1", "todo-1", { labelIds: ["l-2"] });

      const arg = prisma.todo.update.mock.calls[0]![0] as {
        data: { labels: { deleteMany: object; create: { labelId: string }[] } };
      };
      expect(arg.data.labels.deleteMany).toEqual({});
      expect(arg.data.labels.create).toEqual([{ labelId: "l-2" }]);
    });
  });

  describe("clearDescription", () => {
    it("sets the description to null on the caller's todo", async () => {
      prisma.todo.findUnique.mockResolvedValue(
        makeTodoRow({ description: "x" }) as never,
      );
      prisma.todo.update.mockResolvedValue(makeTodoRow() as never);

      const result = await service.clearDescription("user-1", "todo-1");

      expect(prisma.todo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "todo-1" },
          data: { description: null },
        }),
      );
      expect(result.description).toBeNull();
    });

    it("404s a todo that isn't the caller's and writes nothing", async () => {
      prisma.todo.findUnique.mockResolvedValue(
        makeTodoRow({ ownerUserId: "someone-else" }) as never,
      );
      await expect(
        service.clearDescription("user-1", "todo-1"),
      ).rejects.toThrow();
      expect(prisma.todo.update).not.toHaveBeenCalled();
    });
  });
});

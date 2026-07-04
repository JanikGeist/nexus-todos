import { NotFoundException } from "@nestjs/common";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { TodosService } from "../../src/todos/todos.service";
import { LabelsService } from "../../src/labels/labels.service";
import { PrismaService } from "../../src/prisma/prisma.service";
import { toDateOnly } from "../../src/common/date";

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

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    labels = mockDeep<LabelsService>();
    service = new TodosService(prisma, labels);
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
    it("marks a todo DONE with completedAt", async () => {
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);
      prisma.todo.update.mockResolvedValue(
        makeTodoRow({ status: "DONE", completedAt: new Date() }) as never,
      );

      const result = await service.complete("user-1", "todo-1");

      const arg = prisma.todo.update.mock.calls[0]![0] as {
        data: { status: string; completedAt: Date };
      };
      expect(arg.data.status).toBe("DONE");
      expect(arg.data.completedAt).toBeInstanceOf(Date);
      expect(result.status).toBe("DONE");
    });

    it("clears completion on uncomplete", async () => {
      prisma.todo.findUnique.mockResolvedValue(makeTodoRow() as never);
      prisma.todo.update.mockResolvedValue(makeTodoRow() as never);

      await service.uncomplete("user-1", "todo-1");

      const arg = prisma.todo.update.mock.calls[0]![0] as {
        data: { status: string; completedAt: null };
      };
      expect(arg.data).toEqual({ status: "OPEN", completedAt: null });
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
});

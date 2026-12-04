import { BadRequestException, NotFoundException } from "@nestjs/common";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { RecurringService } from "../../src/recurring/recurring.service";
import { LabelsService } from "../../src/labels/labels.service";
import { MaterializerService } from "../../src/scheduler/materializer.service";
import { PrismaService } from "../../src/prisma/prisma.service";
import { toDateOnly } from "../../src/common/date";
import type { CreateRecurringTodoDto } from "../../src/recurring/dto/create-recurring-todo.dto";

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rec-1",
    ownerUserId: "user-1",
    title: "Standup",
    description: null,
    priority: 2,
    frequency: "WEEKLY",
    interval: 1,
    byWeekday: "1,3,5",
    dayOfMonth: null,
    startDate: toDateOnly("2026-07-06"),
    endDate: null,
    active: true,
    lastMaterializedDate: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    labels: [],
    ...overrides,
  };
}

function baseDto(
  overrides: Partial<CreateRecurringTodoDto> = {},
): CreateRecurringTodoDto {
  return {
    title: "Standup",
    frequency: "WEEKLY",
    byWeekday: [1, 3, 5],
    startDate: "2026-07-06",
    ...overrides,
  };
}

describe("RecurringService", () => {
  let service: RecurringService;
  let prisma: DeepMockProxy<PrismaService>;
  let labels: DeepMockProxy<LabelsService>;
  let materializer: DeepMockProxy<MaterializerService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    labels = mockDeep<LabelsService>();
    materializer = mockDeep<MaterializerService>();
    labels.assertOwnedLabels.mockResolvedValue([]);
    materializer.materializeForTemplate.mockResolvedValue(0);
    service = new RecurringService(prisma, labels, materializer);
  });

  describe("create validation", () => {
    it("rejects WEEKLY without byWeekday", async () => {
      await expect(
        service.create("user-1", baseDto({ byWeekday: [] })),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects MONTHLY without dayOfMonth", async () => {
      await expect(
        service.create(
          "user-1",
          baseDto({ frequency: "MONTHLY", byWeekday: undefined }),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects endDate before startDate", async () => {
      await expect(
        service.create(
          "user-1",
          baseDto({ startDate: "2026-07-10", endDate: "2026-07-01" }),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("encodes byWeekday as a sorted CSV and persists dates", async () => {
      prisma.recurringTodo.create.mockResolvedValue(makeRow() as never);

      await service.create("user-1", baseDto({ byWeekday: [5, 1, 3] }));

      const arg = prisma.recurringTodo.create.mock.calls[0]![0] as {
        data: { byWeekday: string; startDate: Date };
      };
      expect(arg.data.byWeekday).toBe("1,3,5");
      expect(arg.data.startDate).toEqual(toDateOnly("2026-07-06"));
    });

    it("returns byWeekday decoded back to an array", async () => {
      prisma.recurringTodo.create.mockResolvedValue(makeRow() as never);
      const result = await service.create("user-1", baseDto());
      expect(result.byWeekday).toEqual([1, 3, 5]);
    });

    it("materializes the new template immediately", async () => {
      prisma.recurringTodo.create.mockResolvedValue(makeRow() as never);
      await service.create("user-1", baseDto());
      expect(materializer.materializeForTemplate).toHaveBeenCalledWith("rec-1");
    });
  });

  describe("update", () => {
    it("reconciles instances on a schedule change: purges future open todos, resets the watermark, re-materializes", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      prisma.$transaction.mockResolvedValue([] as never);

      await service.update("user-1", "rec-1", { interval: 2 });

      expect(prisma.todo.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            recurringTodoId: "rec-1",
            status: "OPEN",
          }),
        }),
      );
      expect(prisma.recurringTodo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "rec-1" },
          data: expect.objectContaining({
            interval: 2,
            lastMaterializedDate: null,
          }),
        }),
      );
      expect(materializer.materializeForTemplate).toHaveBeenCalledWith("rec-1");
    });

    it("does not touch instances on a content-only edit", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      prisma.recurringTodo.update.mockResolvedValue(makeRow() as never);

      await service.update("user-1", "rec-1", { title: "Renamed" });

      expect(prisma.todo.deleteMany).not.toHaveBeenCalled();
      expect(materializer.materializeForTemplate).not.toHaveBeenCalled();
      expect(prisma.recurringTodo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "rec-1" },
          data: { title: "Renamed" },
        }),
      );
    });

    it("clears endDate when null is passed", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(
        makeRow({ endDate: toDateOnly("2026-12-31") }) as never,
      );
      prisma.$transaction.mockResolvedValue([] as never);

      await service.update("user-1", "rec-1", { endDate: null });

      expect(prisma.recurringTodo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            endDate: null,
            lastMaterializedDate: null,
          }),
        }),
      );
    });

    it("rejects an endDate before startDate", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      await expect(
        service.update("user-1", "rec-1", { endDate: "2026-07-01" }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.recurringTodo.update).not.toHaveBeenCalled();
    });
  });

  describe("pause", () => {
    it("deactivates the template and removes its upcoming open todos", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      prisma.$transaction.mockResolvedValue([] as never);

      await service.pause("user-1", "rec-1");

      expect(prisma.todo.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            recurringTodoId: "rec-1",
            status: "OPEN",
          }),
        }),
      );
      expect(prisma.recurringTodo.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "rec-1" },
          data: { active: false, lastMaterializedDate: null },
        }),
      );
    });

    it("throws NotFoundException for another user's template", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(
        makeRow({ ownerUserId: "other" }) as never,
      );
      await expect(service.pause("user-1", "rec-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("get", () => {
    it("throws NotFoundException when owned by another user", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(
        makeRow({ ownerUserId: "other" }) as never,
      );
      await expect(service.get("user-1", "rec-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("delete", () => {
    it("purges future open instances when purgeFuture is set", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      prisma.todo.deleteMany.mockResolvedValue({ count: 3 } as never);
      prisma.recurringTodo.delete.mockResolvedValue(makeRow() as never);

      await service.delete("user-1", "rec-1", true);

      expect(prisma.todo.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            recurringTodoId: "rec-1",
            status: "OPEN",
          }),
        }),
      );
      expect(prisma.recurringTodo.delete).toHaveBeenCalledWith({
        where: { id: "rec-1" },
      });
    });

    it("does not purge when purgeFuture is false", async () => {
      prisma.recurringTodo.findUnique.mockResolvedValue(makeRow() as never);
      prisma.recurringTodo.delete.mockResolvedValue(makeRow() as never);

      await service.delete("user-1", "rec-1", false);

      expect(prisma.todo.deleteMany).not.toHaveBeenCalled();
    });
  });
});

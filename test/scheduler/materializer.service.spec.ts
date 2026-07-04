import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { MaterializerService } from "../../src/scheduler/materializer.service";
import { PrismaService } from "../../src/prisma/prisma.service";
import { toDateOnly } from "../../src/common/date";

function makeTemplate(overrides: Record<string, unknown> = {}) {
  return {
    id: "rec-1",
    ownerUserId: "user-1",
    title: "Water plants",
    description: null,
    priority: 3,
    frequency: "DAILY",
    interval: 1,
    byWeekday: null,
    dayOfMonth: null,
    startDate: toDateOnly("2026-07-06"),
    endDate: null,
    active: true,
    lastMaterializedDate: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    labels: [{ recurringTodoId: "rec-1", labelId: "l-1" }],
    ...overrides,
  };
}

describe("MaterializerService", () => {
  let service: MaterializerService;
  let prisma: DeepMockProxy<PrismaService>;
  const now = new Date("2026-07-06T02:00:00Z");

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new MaterializerService(prisma);
  });

  it("upserts an instance per occurrence in the 14-day window and copies labels", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);
    prisma.todo.upsert.mockResolvedValue({} as never);
    prisma.recurringTodo.update.mockResolvedValue({} as never);

    const created = await service.materialize(now);

    // 2026-07-06 .. 2026-07-20 inclusive = 15 days
    expect(created).toBe(15);
    expect(prisma.todo.upsert).toHaveBeenCalledTimes(15);

    const first = prisma.todo.upsert.mock.calls[0]![0] as {
      where: {
        recurringTodoId_dueDate: { recurringTodoId: string; dueDate: Date };
      };
      create: {
        labels: { create: { labelId: string }[] };
        recurringTodoId: string;
      };
    };
    expect(first.where.recurringTodoId_dueDate.dueDate).toEqual(
      toDateOnly("2026-07-06"),
    );
    expect(first.create.labels.create).toEqual([{ labelId: "l-1" }]);
    expect(first.create.recurringTodoId).toBe("rec-1");
  });

  it("advances the watermark to the window horizon", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);
    prisma.todo.upsert.mockResolvedValue({} as never);
    prisma.recurringTodo.update.mockResolvedValue({} as never);

    await service.materialize(now);

    expect(prisma.recurringTodo.update).toHaveBeenCalledWith({
      where: { id: "rec-1" },
      data: { lastMaterializedDate: toDateOnly("2026-07-20") },
    });
  });

  it("does not re-materialize days already covered by the watermark", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({ lastMaterializedDate: toDateOnly("2026-07-19") }),
    ] as never);
    prisma.todo.upsert.mockResolvedValue({} as never);
    prisma.recurringTodo.update.mockResolvedValue({} as never);

    const created = await service.materialize(now);

    // Only 2026-07-20 remains within the horizon
    expect(created).toBe(1);
    const call = prisma.todo.upsert.mock.calls[0]![0] as {
      where: { recurringTodoId_dueDate: { dueDate: Date } };
    };
    expect(call.where.recurringTodoId_dueDate.dueDate).toEqual(
      toDateOnly("2026-07-20"),
    );
  });

  it("isolates failures per template", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({ id: "rec-bad" }),
      makeTemplate({ id: "rec-ok" }),
    ] as never);
    prisma.todo.upsert.mockResolvedValue({} as never);
    prisma.recurringTodo.update.mockResolvedValue({} as never);
    // Make the first template's watermark update throw.
    prisma.recurringTodo.update.mockRejectedValueOnce(new Error("db down"));

    const created = await service.materialize(now);

    // First template threw on its watermark update (count not tallied);
    // the second fully succeeds and contributes 15.
    expect(created).toBe(15);
    expect(prisma.recurringTodo.update).toHaveBeenCalledTimes(2);
  });
});

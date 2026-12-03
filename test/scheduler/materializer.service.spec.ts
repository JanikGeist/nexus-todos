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
    (prisma.$transaction as jest.Mock).mockImplementation(
      (fn: (tx: unknown) => unknown) => fn(prisma),
    );
    prisma.todo.findMany.mockResolvedValue([]);
    prisma.todo.createMany.mockImplementation(
      (args) =>
        Promise.resolve({
          count: (args!.data as unknown[]).length,
        }) as never,
    );
    prisma.todoLabel.createMany.mockResolvedValue({ count: 0 });
    prisma.recurringTodo.update.mockResolvedValue({} as never);
    service = new MaterializerService(prisma);
  });

  type TodoRows = {
    id: string;
    dueDate: Date;
    recurringTodoId: string;
    ownerUserId: string;
  }[];
  const insertedTodos = (call = 0) =>
    prisma.todo.createMany.mock.calls[call]![0]!.data as TodoRows;

  it("inserts every occurrence in the 14-day window in one statement, labels in another", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);

    const created = await service.materialize(now);

    // 2026-07-06 .. 2026-07-20 inclusive = 15 days
    expect(created).toBe(15);
    expect(prisma.todo.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.todo.createMany.mock.calls[0]![0]).toMatchObject({
      skipDuplicates: true,
    });
    const rows = insertedTodos();
    expect(rows).toHaveLength(15);
    expect(rows[0]!.dueDate).toEqual(toDateOnly("2026-07-06"));
    expect(rows[0]!.recurringTodoId).toBe("rec-1");

    expect(prisma.todoLabel.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.todoLabel.createMany.mock.calls[0]![0]!.data).toEqual(
      rows.map((r) => ({ todoId: r.id, labelId: "l-1" })),
    );
  });

  it("skips days that already have an instance", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);
    prisma.todo.findMany.mockResolvedValue([
      { dueDate: toDateOnly("2026-07-06") },
      { dueDate: toDateOnly("2026-07-07") },
    ] as never);

    const created = await service.materialize(now);

    expect(created).toBe(13);
    expect(insertedTodos()[0]!.dueDate).toEqual(toDateOnly("2026-07-08"));
  });

  it("labels only the rows a concurrent run didn't insert first", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);
    prisma.todo.createMany.mockResolvedValue({ count: 1 });
    prisma.todo.findMany
      .mockResolvedValueOnce([])
      .mockImplementationOnce(
        () => Promise.resolve([{ id: insertedTodos()[3]!.id }]) as never,
      );

    const created = await service.materialize(now);

    expect(created).toBe(1);
    expect(prisma.todoLabel.createMany.mock.calls[0]![0]!.data).toEqual([
      { todoId: insertedTodos()[3]!.id, labelId: "l-1" },
    ]);
  });

  it("writes no label rows for a template without labels", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({ labels: [] }),
    ] as never);

    await service.materialize(now);

    expect(prisma.todoLabel.createMany).not.toHaveBeenCalled();
  });

  it("advances the watermark to the window horizon", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([makeTemplate()] as never);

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

    const created = await service.materialize(now);

    // Only 2026-07-20 remains within the horizon
    expect(created).toBe(1);
    expect(insertedTodos().map((r) => r.dueDate)).toEqual([
      toDateOnly("2026-07-20"),
    ]);
  });

  it("writes nothing when the watermark already covers the window", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({ lastMaterializedDate: toDateOnly("2026-07-20") }),
    ] as never);

    const created = await service.materialize(now);

    expect(created).toBe(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.todo.createMany).not.toHaveBeenCalled();
    expect(prisma.recurringTodo.update).not.toHaveBeenCalled();
  });

  it("moves the watermark even when the window has no occurrence", async () => {
    // Weekly on Sunday (0) only; the window's one new day is a Monday.
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({
        frequency: "WEEKLY",
        byWeekday: "0",
        lastMaterializedDate: toDateOnly("2026-07-19"),
      }),
    ] as never);

    const created = await service.materialize(now);

    expect(created).toBe(0);
    expect(prisma.todo.createMany).not.toHaveBeenCalled();
    expect(prisma.recurringTodo.update).toHaveBeenCalledWith({
      where: { id: "rec-1" },
      data: { lastMaterializedDate: toDateOnly("2026-07-20") },
    });
  });

  it("isolates failures per template", async () => {
    prisma.recurringTodo.findMany.mockResolvedValue([
      makeTemplate({ id: "rec-bad" }),
      makeTemplate({ id: "rec-ok" }),
    ] as never);
    // Make the first template's watermark update throw.
    prisma.recurringTodo.update.mockRejectedValueOnce(new Error("db down"));

    const created = await service.materialize(now);

    // First template threw (its transaction rolls back, count not tallied);
    // the second fully succeeds and contributes 15.
    expect(created).toBe(15);
    expect(prisma.recurringTodo.update).toHaveBeenCalledTimes(2);
  });
});

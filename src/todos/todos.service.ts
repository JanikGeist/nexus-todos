import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { LabelsService } from "../labels/labels.service";
import { toDateOnly, todayUtc } from "../common/date";
import { pageArgs, toPage } from "../common/page.dto";
import { NotificationsClient } from "../notifications/notifications.client";
import type { CreateTodoDto } from "./dto/create-todo.dto";
import type { UpdateTodoDto } from "./dto/update-todo.dto";
import type { QueryTodosDto } from "./dto/query-todos.dto";

const withLabels = {
  labels: { include: { label: true } },
} satisfies Prisma.TodoInclude;

type TodoRow = Prisma.TodoGetPayload<{ include: typeof withLabels }>;

// 1=Low 2=Medium 3=High 4=Urgent — only High/Urgent are called out in the push.
const PRIORITY_LABELS: Record<number, string> = { 3: "High", 4: "Urgent" };

@Injectable()
export class TodosService {
  private readonly logger = new Logger(TodosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly labels: LabelsService,
    private readonly notifications: NotificationsClient,
  ) {}

  async create(ownerUserId: string, dto: CreateTodoDto) {
    const labelIds = await this.labels.assertOwnedLabels(
      ownerUserId,
      dto.labelIds ?? [],
    );

    const todo = await this.prisma.todo.create({
      data: {
        ownerUserId,
        title: dto.title,
        description: dto.description ?? null,
        dueDate: dto.dueDate ? toDateOnly(dto.dueDate) : null,
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        labels: { create: labelIds.map((labelId) => ({ labelId })) },
      },
      include: withLabels,
    });

    if (todo.dueDate && todo.dueDate.getTime() === todayUtc().getTime()) {
      this.notifyDueToday(todo);
    }

    return this.map(todo);
  }

  /**
   * Best-effort, non-blocking push confirming a todo that was created for today.
   * Creation must succeed and return promptly even if nexus-notifications is
   * down, so this fires and forgets (errors are logged, never thrown).
   */
  private notifyDueToday(todo: TodoRow): void {
    const priorityLabel = PRIORITY_LABELS[todo.priority];
    const body = priorityLabel
      ? `“${todo.title}” is due today. (${priorityLabel} priority)`
      : `“${todo.title}” is due today.`;

    void this.notifications
      .send({
        recipientUserId: todo.ownerUserId,
        channels: ["browser", "ntfy"],
        title: "Todo due today",
        body,
        contextKey: "todos-created-due-today",
        data: { todoId: todo.id, priority: todo.priority },
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to send same-day notification for todo ${todo.id}: ${String(err)}`,
        );
      });
  }

  async list(ownerUserId: string, query: QueryTodosDto) {
    const where: Prisma.TodoWhereInput = { ownerUserId };

    if (query.day) {
      where.dueDate = toDateOnly(query.day);
    } else if (query.from || query.to) {
      where.dueDate = {
        ...(query.from ? { gte: toDateOnly(query.from) } : {}),
        ...(query.to ? { lte: toDateOnly(query.to) } : {}),
      };
    }
    if (query.status) where.status = query.status;
    if (query.priority !== undefined) where.priority = query.priority;
    if (query.labelId) where.labels = { some: { labelId: query.labelId } };

    const todos = await this.prisma.todo.findMany({
      where,
      include: withLabels,
      orderBy: [
        { priority: "desc" },
        { dueDate: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      ...pageArgs(query),
    });
    return toPage(todos, query, (t) => this.map(t));
  }

  async get(ownerUserId: string, id: string) {
    return this.map(await this.getOwnedTodo(ownerUserId, id));
  }

  async update(ownerUserId: string, id: string, dto: UpdateTodoDto) {
    await this.getOwnedTodo(ownerUserId, id);

    const data: Prisma.TodoUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.dueDate !== undefined)
      data.dueDate = dto.dueDate === null ? null : toDateOnly(dto.dueDate);
    if (dto.priority !== undefined) data.priority = dto.priority;

    if (dto.labelIds !== undefined) {
      const labelIds = await this.labels.assertOwnedLabels(
        ownerUserId,
        dto.labelIds,
      );
      data.labels = {
        deleteMany: {},
        create: labelIds.map((labelId) => ({ labelId })),
      };
    }

    const todo = await this.prisma.todo.update({
      where: { id },
      data,
      include: withLabels,
    });
    return this.map(todo);
  }

  async delete(ownerUserId: string, id: string): Promise<void> {
    await this.getOwnedTodo(ownerUserId, id);
    await this.prisma.todo.delete({ where: { id } });
  }

  /**
   * Deletes all of these todos or none: if one of them isn't the caller's (or
   * doesn't exist), nothing is deleted and the 404 names the missing ids.
   */
  async deleteMany(ownerUserId: string, ids: string[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const owned = await tx.todo.findMany({
        where: { id: { in: ids }, ownerUserId },
        select: { id: true },
      });
      const found = new Set(owned.map((todo) => todo.id));
      const missing = ids.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw new NotFoundException(`Todos not found: ${missing.join(", ")}`);
      }
      await tx.todo.deleteMany({ where: { id: { in: ids }, ownerUserId } });
    });
  }

  async complete(ownerUserId: string, id: string) {
    await this.getOwnedTodo(ownerUserId, id);
    const todo = await this.prisma.todo.update({
      where: { id },
      data: { status: "DONE", completedAt: new Date() },
      include: withLabels,
    });

    // Only a due-today (or overdue) completion can be the one that clears the
    // day; completing a future-dated or undated todo never triggers this.
    if (todo.dueDate && todo.dueDate.getTime() <= todayUtc().getTime()) {
      await this.notifyIfDayCleared(ownerUserId);
    }

    return this.map(todo);
  }

  /**
   * If no open todos remain due today or earlier, congratulate the user. The
   * count query is awaited so completion stays deterministic, but is wrapped so
   * a notifications/DB hiccup can never fail an already-committed completion.
   */
  private async notifyIfDayCleared(ownerUserId: string): Promise<void> {
    try {
      const remaining = await this.prisma.todo.count({
        where: {
          ownerUserId,
          status: "OPEN",
          dueDate: { not: null, lte: todayUtc() },
        },
      });
      if (remaining === 0) this.notifyDayCleared(ownerUserId);
    } catch (err) {
      this.logger.warn(
        `Failed day-cleared check for ${ownerUserId}: ${String(err)}`,
      );
    }
  }

  /** Best-effort, non-blocking "you're done for today" push (errors logged). */
  private notifyDayCleared(ownerUserId: string): void {
    void this.notifications
      .send({
        recipientUserId: ownerUserId,
        channels: ["browser", "ntfy"],
        title: "All done for today 🎉",
        body: "You've completed every todo due today. Nice work!",
        contextKey: "todos-day-cleared",
        channelOverrides: { ntfy: { tags: ["tada"], priority: 3 } },
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to send day-cleared notification for ${ownerUserId}: ${String(err)}`,
        );
      });
  }

  async uncomplete(ownerUserId: string, id: string) {
    await this.getOwnedTodo(ownerUserId, id);
    const todo = await this.prisma.todo.update({
      where: { id },
      data: { status: "OPEN", completedAt: null },
      include: withLabels,
    });
    return this.map(todo);
  }

  private async getOwnedTodo(
    ownerUserId: string,
    id: string,
  ): Promise<TodoRow> {
    const todo = await this.prisma.todo.findUnique({
      where: { id },
      include: withLabels,
    });
    // 404 (not 403) on ownership miss so existence is not leaked.
    if (!todo || todo.ownerUserId !== ownerUserId) {
      throw new NotFoundException("Todo not found");
    }
    return todo;
  }

  /** Flattens the TodoLabel join rows into a plain labels array. */
  private map(todo: TodoRow) {
    const { labels, ...rest } = todo;
    return { ...rest, labels: labels.map((tl) => tl.label) };
  }
}

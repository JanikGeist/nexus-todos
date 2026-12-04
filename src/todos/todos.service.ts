import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { LabelsService } from "../labels/labels.service";
import {
  berlinDayEnd,
  berlinDayStart,
  toDateOnly,
  todayUtc,
} from "../common/date";
import { pageArgs, toPage } from "../common/page.dto";
import {
  NotificationsClient,
  type OutgoingNotification,
} from "../notifications/notifications.client";
import type { CreateTodoDto } from "./dto/create-todo.dto";
import type { UpdateTodoDto } from "./dto/update-todo.dto";
import type { QueryTodosDto } from "./dto/query-todos.dto";

const withLabels = {
  labels: { include: { label: true } },
} satisfies Prisma.TodoInclude;

type TodoRow = Prisma.TodoGetPayload<{ include: typeof withLabels }>;

/**
 * A list row: everything but the description (TEXT, read per todo with
 * GET /:id), so a list doesn't drag every todo's long text along.
 */
const listRow = {
  id: true,
  ownerUserId: true,
  title: true,
  dueDate: true,
  priority: true,
  status: true,
  completedAt: true,
  recurringTodoId: true,
  createdAt: true,
  updatedAt: true,
  ...withLabels,
} satisfies Prisma.TodoSelect;

// 1=Low 2=Medium 3=High 4=Urgent — only High/Urgent are called out in the push.
const PRIORITY_LABELS: Record<number, string> = { 3: "High", 4: "Urgent" };

/** The push confirming a todo that was created for today. */
function dueTodayNotification(todo: TodoRow): OutgoingNotification {
  const priorityLabel = PRIORITY_LABELS[todo.priority];
  const body = priorityLabel
    ? `“${todo.title}” is due today. (${priorityLabel} priority)`
    : `“${todo.title}” is due today.`;
  return {
    recipientUserId: todo.ownerUserId,
    channels: ["browser", "ntfy"],
    title: "Todo due today",
    body,
    contextKey: "todos-created-due-today",
    data: { todoId: todo.id, priority: todo.priority },
  };
}

/** The "you're done for today" push. */
function dayClearedNotification(ownerUserId: string): OutgoingNotification {
  return {
    recipientUserId: ownerUserId,
    channels: ["browser", "ntfy"],
    title: "All done for today 🎉",
    body: "You've completed every todo due today. Nice work!",
    contextKey: "todos-day-cleared",
    channelOverrides: { ntfy: { tags: ["tada"], priority: 3 } },
  };
}

@Injectable()
export class TodosService {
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

    // The push is stored with the todo: both are created, or neither.
    const todo = await this.prisma.$transaction(async (tx) => {
      const created = await tx.todo.create({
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
      if (
        created.dueDate &&
        created.dueDate.getTime() === todayUtc().getTime()
      ) {
        await this.notifications.send(dueTodayNotification(created), tx);
      }
      return created;
    });

    return this.map(todo);
  }

  async list(ownerUserId: string, query: QueryTodosDto) {
    const where: Prisma.TodoWhereInput = { ownerUserId };

    if (query.day && (query.from || query.to)) {
      throw new BadRequestException(
        "day can't be combined with from or to: use day for one day, from/to for a range",
      );
    }
    if (query.day) {
      where.dueDate = toDateOnly(query.day);
    } else if (query.from || query.to) {
      where.dueDate = {
        ...(query.from ? { gte: toDateOnly(query.from) } : {}),
        ...(query.to ? { lte: toDateOnly(query.to) } : {}),
      };
    }
    if (query.undated === true) {
      if (query.day || query.from || query.to) {
        throw new BadRequestException(
          "undated=true can't be combined with day, from or to",
        );
      }
      where.dueDate = null;
    } else if (query.undated === false && where.dueDate === undefined) {
      where.dueDate = { not: null };
    }
    if (query.status) where.status = query.status;
    if (query.priority !== undefined) where.priority = query.priority;
    if (query.labelId) where.labels = { some: { labelId: query.labelId } };
    if (query.q !== undefined) {
      // Prisma passes % and _ on to MySQL's LIKE: escape them (and the escape
      // character) so q is always plain text.
      const q = query.q.trim().replace(/[\\%_]/g, "\\$&");
      where.OR = [{ title: { contains: q } }, { description: { contains: q } }];
    }

    const byCompletion =
      query.completedFrom !== undefined || query.completedTo !== undefined;
    if (byCompletion) {
      if (query.status === "OPEN") {
        throw new BadRequestException(
          "completedFrom/completedTo list finished todos and can't be combined with status=OPEN",
        );
      }
      if (
        query.completedFrom &&
        query.completedTo &&
        query.completedFrom > query.completedTo
      ) {
        throw new BadRequestException(
          "completedFrom must not be after completedTo",
        );
      }
      where.status = "DONE";
      where.completedAt = {
        ...(query.completedFrom
          ? { gte: berlinDayStart(query.completedFrom) }
          : {}),
        ...(query.completedTo ? { lt: berlinDayEnd(query.completedTo) } : {}),
      };
    }

    const todos = await this.prisma.todo.findMany({
      where,
      select: listRow,
      orderBy: byCompletion
        ? [{ completedAt: "desc" }, { id: "asc" }]
        : [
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

  async clearDescription(ownerUserId: string, id: string) {
    await this.getOwnedTodo(ownerUserId, id);
    const todo = await this.prisma.todo.update({
      where: { id },
      data: { description: null },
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

  /**
   * Completing a done todo changes nothing (a retried call after a lost
   * response must not reset `completedAt` or push again). The conditional
   * update decides which of several parallel calls does the work and sends
   * the notification.
   */
  async complete(ownerUserId: string, id: string) {
    const todo = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.todo.updateMany({
        where: { id, ownerUserId, status: "OPEN" },
        data: { status: "DONE", completedAt: new Date() },
      });
      const done = await tx.todo.findFirst({
        where: { id, ownerUserId },
        include: withLabels,
      });
      // 404 (not 403) on ownership miss so existence is not leaked.
      if (!done) throw new NotFoundException("Todo not found");
      if (count === 0) return done;
      // Only a due-today (or overdue) completion can be the one that clears
      // the day; completing a future-dated or undated todo never triggers it.
      if (done.dueDate && done.dueDate.getTime() <= todayUtc().getTime()) {
        const remaining = await tx.todo.count({
          where: {
            ownerUserId,
            status: "OPEN",
            dueDate: { not: null, lte: todayUtc() },
          },
        });
        // Stored with the completion: both happen, or neither.
        if (remaining === 0) {
          await this.notifications.send(
            dayClearedNotification(ownerUserId),
            tx,
          );
        }
      }
      return done;
    });

    return this.map(todo);
  }

  /** Reopening an open todo changes nothing. */
  async uncomplete(ownerUserId: string, id: string) {
    await this.prisma.todo.updateMany({
      where: { id, ownerUserId, status: "DONE" },
      data: { status: "OPEN", completedAt: null },
    });
    return this.map(await this.getOwnedTodo(ownerUserId, id));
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
  private map<T extends Pick<TodoRow, "labels">>(todo: T) {
    const { labels, ...rest } = todo;
    return { ...rest, labels: labels.map((tl) => tl.label) };
  }
}

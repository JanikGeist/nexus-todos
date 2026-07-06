import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { LabelsService } from "../labels/labels.service";
import { toDateOnly } from "../common/date";
import type { CreateTodoDto } from "./dto/create-todo.dto";
import type { UpdateTodoDto } from "./dto/update-todo.dto";
import type { QueryTodosDto } from "./dto/query-todos.dto";

const withLabels = {
  labels: { include: { label: true } },
} satisfies Prisma.TodoInclude;

type TodoRow = Prisma.TodoGetPayload<{ include: typeof withLabels }>;

@Injectable()
export class TodosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labels: LabelsService,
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
    return this.map(todo);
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
      orderBy: [{ priority: "desc" }, { dueDate: "asc" }, { createdAt: "asc" }],
    });
    return todos.map((t) => this.map(t));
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

  async complete(ownerUserId: string, id: string) {
    await this.getOwnedTodo(ownerUserId, id);
    const todo = await this.prisma.todo.update({
      where: { id },
      data: { status: "DONE", completedAt: new Date() },
      include: withLabels,
    });
    return this.map(todo);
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

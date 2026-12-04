import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type Label } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { type Page, PageQueryDto, pageArgs, toPage } from "../common/page.dto";
import type { CreateLabelDto } from "./dto/create-label.dto";
import type { UpdateLabelDto } from "./dto/update-label.dto";

@Injectable()
export class LabelsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(ownerUserId: string, dto: CreateLabelDto): Promise<Label> {
    try {
      return await this.prisma.label.create({
        data: { ownerUserId, name: dto.name, color: dto.color ?? null },
      });
    } catch (err) {
      throw this.mapUniqueError(err);
    }
  }

  async list(ownerUserId: string, query: PageQueryDto): Promise<Page<Label>> {
    const rows = await this.prisma.label.findMany({
      where: { ownerUserId },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      ...pageArgs(query),
    });
    return toPage(rows, query, (l) => l);
  }

  /** One label with how many todos and recurring todos use it. */
  async get(ownerUserId: string, id: string) {
    const row = await this.prisma.label.findUnique({
      where: { id },
      include: { _count: { select: { todos: true, recurringTodos: true } } },
    });
    if (!row || row.ownerUserId !== ownerUserId) {
      throw new NotFoundException("Label not found");
    }
    const { _count, ...label } = row;
    return {
      ...label,
      todoCount: _count.todos,
      recurringTodoCount: _count.recurringTodos,
    };
  }

  async update(
    ownerUserId: string,
    id: string,
    dto: UpdateLabelDto,
  ): Promise<Label> {
    await this.getOwnedLabel(ownerUserId, id);
    try {
      return await this.prisma.label.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.color !== undefined ? { color: dto.color } : {}),
        },
      });
    } catch (err) {
      throw this.mapUniqueError(err);
    }
  }

  async delete(ownerUserId: string, id: string): Promise<void> {
    await this.getOwnedLabel(ownerUserId, id);
    // Join rows cascade; the todos/recurring todos themselves are untouched.
    await this.prisma.label.delete({ where: { id } });
  }

  /**
   * Validates that every id in labelIds refers to a label owned by the caller.
   * Returns the deduplicated list. Throws BadRequest if any id is unknown or
   * belongs to another user. Used by the todos and recurring modules when
   * assigning labels.
   */
  async assertOwnedLabels(
    ownerUserId: string,
    labelIds: string[],
  ): Promise<string[]> {
    const unique = [...new Set(labelIds)];
    if (unique.length === 0) return [];

    const found = await this.prisma.label.count({
      where: { id: { in: unique }, ownerUserId },
    });
    if (found !== unique.length) {
      throw new BadRequestException(
        "One or more labelIds are unknown or not owned by you",
      );
    }
    return unique;
  }

  private async getOwnedLabel(ownerUserId: string, id: string): Promise<Label> {
    const label = await this.prisma.label.findUnique({ where: { id } });
    // 404 (not 403) on ownership miss so existence is not leaked.
    if (!label || label.ownerUserId !== ownerUserId) {
      throw new NotFoundException("Label not found");
    }
    return label;
  }

  private mapUniqueError(err: unknown): unknown {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return new ConflictException("A label with that name already exists");
    }
    return err;
  }
}

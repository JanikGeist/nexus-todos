import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { LabelsService } from "../labels/labels.service";
import { MaterializerService } from "../scheduler/materializer.service";
import { toDateOnly, todayUtc } from "../common/date";
import { decodeWeekdays, encodeWeekdays } from "../common/weekday";
import { PageQueryDto, pageArgs, toPage } from "../common/page.dto";
import type { Frequency } from "../scheduler/occurrence";
import type { CreateRecurringTodoDto } from "./dto/create-recurring-todo.dto";
import type { UpdateRecurringTodoDto } from "./dto/update-recurring-todo.dto";

const withLabels = {
  labels: { include: { label: true } },
} satisfies Prisma.RecurringTodoInclude;

type RecurringRow = Prisma.RecurringTodoGetPayload<{
  include: typeof withLabels;
}>;

@Injectable()
export class RecurringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labels: LabelsService,
    private readonly materializer: MaterializerService,
  ) {}

  async create(ownerUserId: string, dto: CreateRecurringTodoDto) {
    this.assertValidRule(
      dto.frequency,
      dto.byWeekday,
      dto.dayOfMonth ?? null,
      dto.startDate,
      dto.endDate,
    );
    const labelIds = await this.labels.assertOwnedLabels(
      ownerUserId,
      dto.labelIds ?? [],
    );

    const row = await this.prisma.recurringTodo.create({
      data: {
        ownerUserId,
        title: dto.title,
        description: dto.description ?? null,
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        frequency: dto.frequency,
        ...(dto.interval !== undefined ? { interval: dto.interval } : {}),
        byWeekday: encodeWeekdays(dto.byWeekday),
        dayOfMonth: dto.dayOfMonth ?? null,
        startDate: toDateOnly(dto.startDate),
        endDate: dto.endDate ? toDateOnly(dto.endDate) : null,
        labels: { create: labelIds.map((labelId) => ({ labelId })) },
      },
      include: withLabels,
    });
    // Generate the rolling window immediately so today's occurrence (and the
    // next two weeks) appear without waiting for the nightly cron. Best-effort:
    // the cron backfills if this fails.
    await this.materializer
      .materializeForTemplate(row.id)
      .catch(() => undefined);
    return this.map(row);
  }

  async list(ownerUserId: string, query: PageQueryDto) {
    const rows = await this.prisma.recurringTodo.findMany({
      where: { ownerUserId },
      include: withLabels,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...pageArgs(query),
    });
    return toPage(rows, query, (r) => this.map(r));
  }

  async get(ownerUserId: string, id: string) {
    return this.map(await this.getOwned(ownerUserId, id));
  }

  async update(ownerUserId: string, id: string, dto: UpdateRecurringTodoDto) {
    const existing = await this.getOwned(ownerUserId, id);

    // Validate the rule as it will look after the merge.
    const frequency = dto.frequency ?? (existing.frequency as Frequency);
    const byWeekday = dto.byWeekday ?? decodeWeekdays(existing.byWeekday);
    const dayOfMonth = dto.dayOfMonth ?? existing.dayOfMonth ?? null;
    const startDate =
      dto.startDate ?? existing.startDate.toISOString().slice(0, 10);
    const endDate =
      dto.endDate === null
        ? undefined // explicitly cleared → open-ended
        : (dto.endDate ??
          (existing.endDate
            ? existing.endDate.toISOString().slice(0, 10)
            : undefined));
    this.assertValidRule(frequency, byWeekday, dayOfMonth, startDate, endDate);

    const data: Prisma.RecurringTodoUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.frequency !== undefined) data.frequency = dto.frequency;
    if (dto.interval !== undefined) data.interval = dto.interval;
    if (dto.byWeekday !== undefined)
      data.byWeekday = encodeWeekdays(dto.byWeekday);
    if (dto.dayOfMonth !== undefined) data.dayOfMonth = dto.dayOfMonth;
    if (dto.startDate !== undefined) data.startDate = toDateOnly(dto.startDate);
    if (dto.endDate !== undefined)
      data.endDate = dto.endDate === null ? null : toDateOnly(dto.endDate);
    if (dto.active !== undefined) data.active = dto.active;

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

    // A change to the schedule (or the active flag) reconciles already-generated
    // instances: drop the not-yet-due open ones and reset the watermark so the
    // new rule regenerates the rolling window. Content-only edits (title,
    // priority, description, labels) apply to future occurrences only and leave
    // existing instances untouched.
    const scheduleChanged =
      dto.frequency !== undefined ||
      dto.interval !== undefined ||
      dto.byWeekday !== undefined ||
      dto.dayOfMonth !== undefined ||
      dto.startDate !== undefined ||
      dto.endDate !== undefined ||
      dto.active !== undefined;

    if (scheduleChanged) {
      await this.prisma.$transaction([
        this.prisma.todo.deleteMany({
          where: {
            recurringTodoId: id,
            status: "OPEN",
            dueDate: { gte: todayUtc() },
          },
        }),
        this.prisma.recurringTodo.update({
          where: { id },
          data: { ...data, lastMaterializedDate: null },
        }),
      ]);
      await this.materializer.materializeForTemplate(id).catch(() => undefined);
    } else {
      await this.prisma.recurringTodo.update({ where: { id }, data });
    }

    return this.map(await this.getOwned(ownerUserId, id));
  }

  /** Stops the template: no new instances, upcoming open ones are removed. */
  pause(ownerUserId: string, id: string) {
    return this.update(ownerUserId, id, { active: false });
  }

  /**
   * Deletes the template. Already-generated todos keep existing (their
   * recurringTodoId is nulled by the FK). With purgeFuture, not-yet-due open
   * instances (dueDate >= today) are removed first.
   */
  async delete(
    ownerUserId: string,
    id: string,
    purgeFuture = false,
  ): Promise<void> {
    await this.getOwned(ownerUserId, id);
    if (purgeFuture) {
      await this.prisma.todo.deleteMany({
        where: {
          recurringTodoId: id,
          status: "OPEN",
          dueDate: { gte: todayUtc() },
        },
      });
    }
    await this.prisma.recurringTodo.delete({ where: { id } });
  }

  private assertValidRule(
    frequency: Frequency,
    byWeekday: number[] | undefined,
    dayOfMonth: number | null,
    startDate: string,
    endDate: string | undefined,
  ): void {
    if (frequency === "WEEKLY" && (!byWeekday || byWeekday.length === 0)) {
      throw new BadRequestException(
        "WEEKLY recurrence requires a non-empty byWeekday",
      );
    }
    if (frequency === "MONTHLY" && dayOfMonth === null) {
      throw new BadRequestException("MONTHLY recurrence requires dayOfMonth");
    }
    if (endDate && toDateOnly(endDate) < toDateOnly(startDate)) {
      throw new BadRequestException("endDate must not be before startDate");
    }
  }

  private async getOwned(
    ownerUserId: string,
    id: string,
  ): Promise<RecurringRow> {
    const row = await this.prisma.recurringTodo.findUnique({
      where: { id },
      include: withLabels,
    });
    // 404 (not 403) on ownership miss so existence is not leaked.
    if (!row || row.ownerUserId !== ownerUserId) {
      throw new NotFoundException("Recurring todo not found");
    }
    return row;
  }

  private map(row: RecurringRow) {
    const { labels, byWeekday, ...rest } = row;
    return {
      ...rest,
      byWeekday: decodeWeekdays(byWeekday),
      labels: labels.map((tl) => tl.label),
    };
  }
}

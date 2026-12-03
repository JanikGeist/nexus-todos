import { randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import type { RecurringTodo, RecurringTodoLabel } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { addDays, todayUtc } from "../common/date";
import { decodeWeekdays } from "../common/weekday";
import { computeOccurrences, type Frequency } from "./occurrence";

const WINDOW_DAYS = Number.parseInt(
  process.env["MATERIALIZE_WINDOW_DAYS"] ?? "14",
  10,
);

type TemplateWithLabels = RecurringTodo & { labels: RecurringTodoLabel[] };

@Injectable()
export class MaterializerService {
  private readonly logger = new Logger(MaterializerService.name);

  /** Nightly: generate concrete Todo instances for the rolling window. */
  @Cron("0 1 * * *")
  async materialize(now: Date = new Date()): Promise<number> {
    const today = todayUtc(now);
    const rangeEnd = addDays(today, WINDOW_DAYS);

    const templates = await this.prisma.recurringTodo.findMany({
      where: {
        active: true,
        OR: [{ endDate: null }, { endDate: { gte: today } }],
      },
      include: { labels: true },
    });

    let created = 0;
    for (const template of templates) {
      try {
        created += await this.materializeTemplate(template, today, rangeEnd);
      } catch (err) {
        this.logger.warn(
          `Failed to materialize recurring todo ${template.id}: ${String(err)}`,
        );
      }
    }
    if (created > 0) {
      this.logger.log(`Materialized ${created} todo instance(s)`);
    }
    return created;
  }

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Materialize the rolling window for a single template (used on create and
   * after a schedule-changing update, so instances appear without waiting for
   * the nightly cron). No-ops if the template is inactive or already ended.
   */
  async materializeForTemplate(
    templateId: string,
    now: Date = new Date(),
  ): Promise<number> {
    const today = todayUtc(now);
    const rangeEnd = addDays(today, WINDOW_DAYS);
    const template = await this.prisma.recurringTodo.findFirst({
      where: {
        id: templateId,
        active: true,
        OR: [{ endDate: null }, { endDate: { gte: today } }],
      },
      include: { labels: true },
    });
    if (!template) return 0;
    return this.materializeTemplate(template, today, rangeEnd);
  }

  private async materializeTemplate(
    template: TemplateWithLabels,
    today: Date,
    rangeEnd: Date,
  ): Promise<number> {
    // Start after the watermark (never re-touch past/deleted instances); on the
    // first run, start from today so we don't backfill the whole history.
    const watermarkStart = template.lastMaterializedDate
      ? addDays(template.lastMaterializedDate, 1)
      : today;
    const rangeStart = maxDate(template.startDate, watermarkStart);

    const rule = {
      frequency: template.frequency as Frequency,
      interval: template.interval,
      byWeekday: decodeWeekdays(template.byWeekday),
      dayOfMonth: template.dayOfMonth,
      startDate: template.startDate,
      endDate: template.endDate,
    };

    const occurrences = computeOccurrences(rule, rangeStart, rangeEnd);
    const watermark = maxDate(
      rangeEnd,
      template.lastMaterializedDate ?? rangeEnd,
    );
    const watermarkMoves =
      template.lastMaterializedDate?.getTime() !== watermark.getTime();
    if (occurrences.length === 0 && !watermarkMoves) return 0;

    // A handful of statements per template, whatever the window holds: the
    // days that already have an instance, one multi-row INSERT for the todos
    // and one for their labels, and the watermark.
    return this.prisma.$transaction(async (tx) => {
      let created = 0;
      if (occurrences.length > 0) {
        const existing = await tx.todo.findMany({
          where: { recurringTodoId: template.id, dueDate: { in: occurrences } },
          select: { dueDate: true },
        });
        const taken = new Set(existing.map((t) => t.dueDate?.getTime()));
        const rows = occurrences
          .filter((dueDate) => !taken.has(dueDate.getTime()))
          .map((dueDate) => ({
            id: randomUUID(),
            ownerUserId: template.ownerUserId,
            title: template.title,
            description: template.description,
            priority: template.priority,
            dueDate,
            recurringTodoId: template.id,
          }));
        if (rows.length > 0) {
          // The @@unique([recurringTodoId, dueDate]) still guards a concurrent
          // run: its rows are skipped, and so are their labels below.
          created = (
            await tx.todo.createMany({ data: rows, skipDuplicates: true })
          ).count;
          if (template.labels.length > 0 && created > 0) {
            const inserted =
              created === rows.length
                ? rows
                : await tx.todo.findMany({
                    where: { id: { in: rows.map((r) => r.id) } },
                    select: { id: true },
                  });
            await tx.todoLabel.createMany({
              data: inserted.flatMap((todo) =>
                template.labels.map((l) => ({
                  todoId: todo.id,
                  labelId: l.labelId,
                })),
              ),
              skipDuplicates: true,
            });
          }
        }
      }

      if (watermarkMoves) {
        await tx.recurringTodo.update({
          where: { id: template.id },
          data: { lastMaterializedDate: watermark },
        });
      }
      return created;
    });
  }
}

function maxDate(a: Date, b: Date): Date {
  return a >= b ? a : b;
}

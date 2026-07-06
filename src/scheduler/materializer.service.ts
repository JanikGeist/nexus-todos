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

    for (const dueDate of occurrences) {
      // Idempotent: the @@unique([recurringTodoId, dueDate]) guards duplicates,
      // and update:{} keeps any already-completed instance untouched.
      await this.prisma.todo.upsert({
        where: {
          recurringTodoId_dueDate: { recurringTodoId: template.id, dueDate },
        },
        update: {},
        create: {
          ownerUserId: template.ownerUserId,
          title: template.title,
          description: template.description,
          priority: template.priority,
          dueDate,
          recurringTodoId: template.id,
          labels: {
            create: template.labels.map((l) => ({ labelId: l.labelId })),
          },
        },
      });
    }

    await this.prisma.recurringTodo.update({
      where: { id: template.id },
      data: {
        lastMaterializedDate: maxDate(
          rangeEnd,
          template.lastMaterializedDate ?? rangeEnd,
        ),
      },
    });

    return occurrences.length;
  }
}

function maxDate(a: Date, b: Date): Date {
  return a >= b ? a : b;
}

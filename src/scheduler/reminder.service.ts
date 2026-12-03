import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { todayUtc } from "../common/date";
import {
  NotificationsClient,
  type OutgoingNotification,
} from "../notifications/notifications.client";
import { formatReminder, type ReminderTodo } from "./reminder-format";

/** Long enough to read every due todo and write the outbox rows in batches. */
const RUN_TIMEOUT_MS = 60_000;

/** Thrown inside the run's transaction when the day was already sent. */
class AlreadySent extends Error {}

@Injectable()
export class ReminderService {
  private readonly logger = new Logger(ReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsClient,
  ) {}

  /**
   * Morning: one push per user summarizing todos due today or overdue.
   *
   * A day is sent once: the run writes its `reminder_runs` row in the same
   * transaction as the pushes, so a second run (another replica, a retry, a
   * restart in the cron minute) waits on the first one's row and then finds
   * the day taken, and a failed run leaves the day free for the next try.
   */
  @Cron("0 7 * * *")
  async sendReminders(now: Date = new Date()): Promise<number> {
    const today = todayUtc(now);

    let sent: number;
    try {
      sent = await this.prisma.$transaction(
        async (tx) => {
          try {
            await tx.reminderRun.create({ data: { day: today } });
          } catch (err) {
            if (
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === "P2002"
            ) {
              throw new AlreadySent();
            }
            throw err;
          }

          const rows = await tx.todo.findMany({
            where: { status: "OPEN", dueDate: { not: null, lte: today } },
            select: {
              ownerUserId: true,
              title: true,
              dueDate: true,
              priority: true,
            },
            orderBy: [{ dueDate: "asc" }, { priority: "desc" }],
          });
          const pushes = reminderPushes(rows, now);
          await this.notifications.sendMany(pushes, tx);
          return pushes.length;
        },
        { timeout: RUN_TIMEOUT_MS },
      );
    } catch (err) {
      if (err instanceof AlreadySent) {
        this.logger.log(
          `Todo reminders for ${today.toISOString().slice(0, 10)} were already sent`,
        );
        return 0;
      }
      throw err;
    }

    if (sent > 0) this.logger.log(`Sent ${sent} todo reminder(s)`);
    return sent;
  }
}

/** Groups the due todos by user into one push each. */
function reminderPushes(
  rows: {
    ownerUserId: string;
    title: string;
    dueDate: Date | null;
    priority: number;
  }[],
  now: Date,
): OutgoingNotification[] {
  const byUser = new Map<string, ReminderTodo[]>();
  for (const row of rows) {
    if (!row.dueDate) continue; // `not: null` already excludes these; satisfies the type.
    const list = byUser.get(row.ownerUserId) ?? [];
    list.push({
      title: row.title,
      dueDate: row.dueDate,
      priority: row.priority,
    });
    byUser.set(row.ownerUserId, list);
  }

  return [...byUser].map(([ownerUserId, todos]) => {
    const { title, body, dueToday, overdue } = formatReminder(todos, now);
    return {
      recipientUserId: ownerUserId,
      channels: ["browser", "ntfy"],
      title,
      body,
      contextKey: "todos-daily-reminder",
      data: { dueToday, overdue },
      channelOverrides: {
        ntfy: {
          tags: overdue > 0 ? ["warning"] : ["memo"],
          priority: overdue > 0 ? 4 : 3,
        },
      },
    };
  });
}

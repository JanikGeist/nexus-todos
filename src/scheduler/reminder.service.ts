import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../prisma/prisma.service";
import { todayUtc } from "../common/date";
import { NotificationsClient } from "../notifications/notifications.client";
import { formatReminder, type ReminderTodo } from "./reminder-format";

@Injectable()
export class ReminderService {
  private readonly logger = new Logger(ReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsClient,
  ) {}

  /** Morning: one push per user summarizing todos due today or overdue. */
  @Cron("0 7 * * *")
  async sendReminders(now: Date = new Date()): Promise<number> {
    const today = todayUtc(now);

    const rows = await this.prisma.todo.findMany({
      where: { status: "OPEN", dueDate: { not: null, lte: today } },
      select: { ownerUserId: true, title: true, dueDate: true, priority: true },
      orderBy: [{ dueDate: "asc" }, { priority: "desc" }],
    });

    // Group by user in memory so we can both count and itemize per recipient.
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

    let sent = 0;
    for (const [ownerUserId, todos] of byUser) {
      const { title, body, dueToday, overdue } = formatReminder(todos, now);
      try {
        await this.notifications.send({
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
        });
        sent += 1;
      } catch (err) {
        this.logger.warn(
          `Failed to send reminder to ${ownerUserId}: ${String(err)}`,
        );
      }
    }
    if (sent > 0) this.logger.log(`Sent ${sent} todo reminder(s)`);
    return sent;
  }
}

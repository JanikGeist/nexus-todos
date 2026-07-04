import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../prisma/prisma.service";
import { todayUtc } from "../common/date";
import { NotificationsClient } from "./notifications.client";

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

    const groups = await this.prisma.todo.groupBy({
      by: ["ownerUserId"],
      where: {
        status: "OPEN",
        dueDate: { not: null, lte: today },
      },
      _count: { _all: true },
    });

    let sent = 0;
    for (const group of groups) {
      const count = group._count._all;
      try {
        await this.notifications.sendReminder({
          recipientUserId: group.ownerUserId,
          title: "Todos due today",
          body: `You have ${count} open todo${count === 1 ? "" : "s"} due or overdue.`,
          count,
        });
        sent += 1;
      } catch (err) {
        this.logger.warn(
          `Failed to send reminder to ${group.ownerUserId}: ${String(err)}`,
        );
      }
    }
    if (sent > 0) this.logger.log(`Sent ${sent} todo reminder(s)`);
    return sent;
  }
}

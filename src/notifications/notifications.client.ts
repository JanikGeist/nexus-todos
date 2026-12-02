import { Injectable } from "@nestjs/common";
import { OutboxService } from "@janikgeist/nexus-messaging";
import type { Prisma } from "@prisma/client";

/** nexus-notifications consumes this command from `nexus.commands`. */
export const SEND_NOTIFICATION_COMMAND = "notifications.send";

export interface OutgoingNotification {
  recipientUserId: string;
  channels: string[];
  title: string;
  body: string;
  contextKey?: string;
  data?: Record<string, unknown>;
  /** Per-channel styling, keyed by channel name (e.g. ntfy: { tags, priority }). */
  channelOverrides?: Record<string, Record<string, unknown>>;
}

/**
 * Sends notifications as `notifications.send` commands through the outbox:
 * the command is stored in this service's database and published to RabbitMQ
 * from there, so it reaches nexus-notifications even if that service, or the
 * broker, is down or deploying right now. Pass the domain change's `tx` so the
 * notification is stored together with it, or not at all.
 */
@Injectable()
export class NotificationsClient {
  constructor(private readonly outbox: OutboxService) {}

  async send(
    notification: OutgoingNotification,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.outbox.enqueueCommand(
      SEND_NOTIFICATION_COMMAND,
      {
        recipientType: "user",
        recipientUserId: notification.recipientUserId,
        channels: notification.channels,
        message: { title: notification.title, body: notification.body },
        ...(notification.contextKey !== undefined
          ? { contextKey: notification.contextKey }
          : {}),
        ...(notification.data !== undefined ? { data: notification.data } : {}),
        ...(notification.channelOverrides !== undefined
          ? { channelOverrides: notification.channelOverrides }
          : {}),
      },
      { tx },
    );
  }
}

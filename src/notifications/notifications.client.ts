import { Injectable } from "@nestjs/common";
import {
  commandDestination,
  MessagePublisher,
  OutboxService,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";

/** nexus-notifications consumes this command from `nexus.commands`. */
export const SEND_NOTIFICATION_COMMAND = "notifications.send";

/** Outbox rows written per INSERT by `sendMany`. */
export const OUTBOX_BATCH_SIZE = 500;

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

function commandData(notification: OutgoingNotification) {
  return {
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
  };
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
  constructor(
    private readonly outbox: OutboxService,
    private readonly publisher: MessagePublisher,
  ) {}

  async send(
    notification: OutgoingNotification,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.outbox.enqueueCommand(
      SEND_NOTIFICATION_COMMAND,
      commandData(notification),
      { tx },
    );
  }

  /**
   * Stores many notifications in `tx` with a few multi-row INSERTs instead of
   * one per notification. The rows are the outbox's own (`outbox_messages`,
   * payload = the envelope), so the relay publishes them like any other once
   * the transaction commits. Returns how many were stored.
   */
  async sendMany(
    notifications: OutgoingNotification[],
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const { exchange, routingKey } = commandDestination(
      SEND_NOTIFICATION_COMMAND,
    );
    const rows = notifications.map((notification) => {
      const envelope = this.publisher.command(
        SEND_NOTIFICATION_COMMAND,
        commandData(notification),
      );
      return {
        id: envelope.id,
        exchange,
        routingKey,
        payload: envelope as unknown as Prisma.InputJsonValue,
      };
    });
    for (let i = 0; i < rows.length; i += OUTBOX_BATCH_SIZE) {
      await tx.outboxMessage.createMany({
        data: rows.slice(i, i + OUTBOX_BATCH_SIZE),
      });
    }
    return rows.length;
  }
}

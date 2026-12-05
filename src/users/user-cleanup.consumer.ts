import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  EVENTS_EXCHANGE,
  MessageConsumers,
  PoisonMessageError,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";

/** Published by nexus-user after an admin deleted a user. */
export const USER_DELETED = "user.user.deleted";

export interface UserDeleted {
  /** The deleted user's Keycloak sub. */
  userId: string;
}

/** Deletes everything a deleted user owned here: todos, recurring templates, labels. */
@Injectable()
export class UserCleanupConsumer implements OnModuleInit {
  private readonly logger = new Logger(UserCleanupConsumer.name);

  constructor(private readonly consumers: MessageConsumers) {}

  async onModuleInit(): Promise<void> {
    await this.consumers.register<UserDeleted, Prisma.TransactionClient>({
      purpose: "user-cleanup",
      bindings: [{ exchange: EVENTS_EXCHANGE, routingKey: USER_DELETED }],
      validate: toUserDeleted,
      handle: async ({ data, tx }) => {
        const removed = await this.removeUser(tx, data.userId);
        this.logger.log(
          `user ${data.userId} deleted: removed ${removed.todos} todo(s), ${removed.recurring} recurring, ${removed.labels} label(s)`,
        );
      },
    });
  }

  /**
   * Runs in the message's transaction, so the rows and the processed-message
   * record go together. Label links cascade with their rows.
   */
  async removeUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<{ todos: number; recurring: number; labels: number }> {
    const todos = await tx.todo.deleteMany({
      where: { ownerUserId: userId },
    });
    const recurring = await tx.recurringTodo.deleteMany({
      where: { ownerUserId: userId },
    });
    const labels = await tx.label.deleteMany({
      where: { ownerUserId: userId },
    });
    return {
      todos: todos.count,
      recurring: recurring.count,
      labels: labels.count,
    };
  }
}

export function toUserDeleted(data: unknown): UserDeleted {
  const userId = (data as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || userId === "") {
    throw new PoisonMessageError("user.user.deleted without a userId");
  }
  return { userId };
}

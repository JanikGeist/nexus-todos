import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  EVENTS_EXCHANGE,
  MessageConsumers,
  PoisonMessageError,
} from "@janikgeist/nexus-messaging";
import { PrismaService } from "../prisma/prisma.service";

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

  constructor(
    private readonly consumers: MessageConsumers,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.consumers.register<UserDeleted>({
      purpose: "user-cleanup",
      bindings: [{ exchange: EVENTS_EXCHANGE, routingKey: USER_DELETED }],
      validate: toUserDeleted,
      handle: async ({ data }) => {
        const removed = await this.removeUser(data.userId);
        this.logger.log(
          `user ${data.userId} deleted: removed ${removed.todos} todo(s), ${removed.recurring} recurring, ${removed.labels} label(s)`,
        );
      },
    });
  }

  /** Idempotent: a second run finds nothing. Label links cascade with their rows. */
  removeUser(
    userId: string,
  ): Promise<{ todos: number; recurring: number; labels: number }> {
    return this.prisma.$transaction(async (tx) => {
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
    });
  }
}

export function toUserDeleted(data: unknown): UserDeleted {
  const userId = (data as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || userId === "") {
    throw new PoisonMessageError("user.user.deleted without a userId");
  }
  return { userId };
}

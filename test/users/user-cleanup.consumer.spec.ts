import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import type {
  ConsumerDefinition,
  MessageConsumers,
  ReceivedMessage,
} from "@janikgeist/nexus-messaging";
import { PoisonMessageError } from "@janikgeist/nexus-messaging";
import type { PrismaService } from "../../src/prisma/prisma.service";
import {
  UserCleanupConsumer,
  toUserDeleted,
  type UserDeleted,
} from "../../src/users/user-cleanup.consumer";

describe("UserCleanupConsumer", () => {
  let prisma: DeepMockProxy<PrismaService>;
  let definition: ConsumerDefinition<UserDeleted>;

  beforeEach(async () => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.todo.deleteMany.mockResolvedValue({ count: 3 });
    prisma.recurringTodo.deleteMany.mockResolvedValue({ count: 1 });
    prisma.label.deleteMany.mockResolvedValue({ count: 2 });
    const consumers = {
      register: jest.fn(async (d: ConsumerDefinition<UserDeleted>) => {
        definition = d;
      }),
    } as unknown as MessageConsumers;
    await new UserCleanupConsumer(
      consumers,
      prisma as unknown as PrismaService,
    ).onModuleInit();
  });

  it("consumes user.user.deleted on todos.user-cleanup", () => {
    expect(definition.purpose).toBe("user-cleanup");
    expect(definition.bindings).toEqual([
      { exchange: "nexus.events", routingKey: "user.user.deleted" },
    ]);
  });

  it("deletes the user's todos, recurring templates and labels", async () => {
    await definition.handle({
      data: { userId: "sub-1" },
    } as ReceivedMessage<UserDeleted>);

    const where = { where: { ownerUserId: "sub-1" } };
    expect(prisma.todo.deleteMany).toHaveBeenCalledWith(where);
    expect(prisma.recurringTodo.deleteMany).toHaveBeenCalledWith(where);
    expect(prisma.label.deleteMany).toHaveBeenCalledWith(where);
  });

  it("parks an event without a userId", () => {
    expect(() => toUserDeleted({})).toThrow(PoisonMessageError);
    expect(() => toUserDeleted(null)).toThrow(PoisonMessageError);
  });
});

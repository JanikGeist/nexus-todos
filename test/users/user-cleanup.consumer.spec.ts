import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import type {
  ConsumerDefinition,
  MessageConsumers,
  ReceivedMessage,
} from "@nexusofconstructs/messaging";
import { PoisonMessageError } from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";
import {
  UserCleanupConsumer,
  toUserDeleted,
  type UserDeleted,
} from "../../src/users/user-cleanup.consumer";

describe("UserCleanupConsumer", () => {
  let tx: DeepMockProxy<Prisma.TransactionClient>;
  let definition: ConsumerDefinition<UserDeleted, Prisma.TransactionClient>;

  beforeEach(async () => {
    tx = mockDeep<Prisma.TransactionClient>();
    tx.todo.deleteMany.mockResolvedValue({ count: 3 });
    tx.recurringTodo.deleteMany.mockResolvedValue({ count: 1 });
    tx.label.deleteMany.mockResolvedValue({ count: 2 });
    const consumers = {
      register: jest.fn(
        async (
          d: ConsumerDefinition<UserDeleted, Prisma.TransactionClient>,
        ) => {
          definition = d;
        },
      ),
    } as unknown as MessageConsumers;
    await new UserCleanupConsumer(consumers).onModuleInit();
  });

  it("consumes user.user.deleted on todos.user-cleanup", () => {
    expect(definition.purpose).toBe("user-cleanup");
    expect(definition.bindings).toEqual([
      { exchange: "nexus.events", routingKey: "user.user.deleted" },
    ]);
  });

  it("deletes the user's todos, recurring templates and labels in the message's transaction", async () => {
    await definition.handle({
      data: { userId: "sub-1" },
      tx: tx as Prisma.TransactionClient,
    } as ReceivedMessage<UserDeleted, Prisma.TransactionClient>);

    const where = { where: { ownerUserId: "sub-1" } };
    expect(tx.todo.deleteMany).toHaveBeenCalledWith(where);
    expect(tx.recurringTodo.deleteMany).toHaveBeenCalledWith(where);
    expect(tx.label.deleteMany).toHaveBeenCalledWith(where);
  });

  it("parks an event without a userId", () => {
    expect(() => toUserDeleted({})).toThrow(PoisonMessageError);
    expect(() => toUserDeleted(null)).toThrow(PoisonMessageError);
  });
});

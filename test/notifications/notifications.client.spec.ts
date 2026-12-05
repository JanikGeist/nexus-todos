import {
  createEnvelope,
  type MessagePublisher,
  type OutboxService,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";
import { NotificationsClient } from "../../src/notifications/notifications.client";

describe("NotificationsClient", () => {
  let client: NotificationsClient;
  let enqueueCommand: jest.Mock;

  beforeEach(() => {
    enqueueCommand = jest.fn().mockResolvedValue({});
    client = new NotificationsClient(
      { enqueueCommand } as unknown as OutboxService,
      {
        command: (routingKey: string, data: unknown) =>
          createEnvelope(routingKey, data, "nexus-todos"),
      } as unknown as MessagePublisher,
    );
  });

  it("queues a notifications.send command with the full contract shape", async () => {
    await client.send({
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      channels: ["browser", "ntfy"],
      title: "Todos due today",
      body: "You have 2 open todos due or overdue.",
      contextKey: "todos-daily-reminder",
      data: { dueToday: 1, overdue: 1 },
      channelOverrides: { ntfy: { tags: ["warning"], priority: 4 } },
    });

    // Contract shape expected by nexus-notifications' SendNotificationDto.
    expect(enqueueCommand).toHaveBeenCalledWith(
      "notifications.send",
      {
        recipientType: "user",
        recipientUserId: "11111111-1111-1111-1111-111111111111",
        channels: ["browser", "ntfy"],
        message: {
          title: "Todos due today",
          body: "You have 2 open todos due or overdue.",
        },
        contextKey: "todos-daily-reminder",
        data: { dueToday: 1, overdue: 1 },
        channelOverrides: { ntfy: { tags: ["warning"], priority: 4 } },
      },
      { tx: undefined },
    );
  });

  it("stores the command in the caller's transaction", async () => {
    const tx = {} as Prisma.TransactionClient;
    await client.send(
      {
        recipientUserId: "11111111-1111-1111-1111-111111111111",
        channels: ["browser"],
        title: "t",
        body: "b",
      },
      tx,
    );

    expect(enqueueCommand.mock.calls[0][2]).toEqual({ tx });
  });

  it("omits optional fields when not provided", async () => {
    await client.send({
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      channels: ["browser"],
      title: "t",
      body: "b",
    });

    expect(enqueueCommand.mock.calls[0][1]).toEqual({
      recipientType: "user",
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      channels: ["browser"],
      message: { title: "t", body: "b" },
    });
  });

  it("fails when the command cannot be stored", async () => {
    enqueueCommand.mockRejectedValue(new Error("database unavailable"));

    await expect(
      client.send({
        recipientUserId: "11111111-1111-1111-1111-111111111111",
        channels: ["browser"],
        title: "t",
        body: "b",
      }),
    ).rejects.toThrow("database unavailable");
  });

  describe("sendMany", () => {
    const note = (i: number) => ({
      recipientUserId: `user-${i}`,
      channels: ["browser"],
      title: "t",
      body: "b",
    });

    it("writes outbox rows in multi-row inserts of at most 500, in the transaction", async () => {
      const createMany = jest.fn().mockResolvedValue({ count: 0 });
      const tx = {
        outboxMessage: { createMany },
      } as unknown as Prisma.TransactionClient;

      const n = await client.sendMany(
        Array.from({ length: 1_001 }, (_, i) => note(i)),
        tx,
      );

      expect(n).toBe(1_001);
      expect(createMany.mock.calls.map((c) => c[0].data.length)).toEqual([
        500, 500, 1,
      ]);
      const row = createMany.mock.calls[0][0].data[0];
      expect(row).toMatchObject({
        exchange: "nexus.commands",
        routingKey: "notifications.send",
        payload: {
          type: "notifications.send",
          data: {
            recipientType: "user",
            recipientUserId: "user-0",
            message: { title: "t", body: "b" },
          },
        },
      });
      expect(row.id).toBe(row.payload.id);
      expect(enqueueCommand).not.toHaveBeenCalled();
    });

    it("writes nothing for an empty list", async () => {
      const createMany = jest.fn();
      const tx = {
        outboxMessage: { createMany },
      } as unknown as Prisma.TransactionClient;

      await expect(client.sendMany([], tx)).resolves.toBe(0);
      expect(createMany).not.toHaveBeenCalled();
    });
  });
});

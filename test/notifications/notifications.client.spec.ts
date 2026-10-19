import type { OutboxService } from "@janikgeist/nexus-messaging";
import type { Prisma } from "@prisma/client";
import { NotificationsClient } from "../../src/notifications/notifications.client";

describe("NotificationsClient", () => {
  let client: NotificationsClient;
  let enqueueCommand: jest.Mock;

  beforeEach(() => {
    enqueueCommand = jest.fn().mockResolvedValue({});
    client = new NotificationsClient({
      enqueueCommand,
    } as unknown as OutboxService);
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
});

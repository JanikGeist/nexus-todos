import {
  DelegationTokenService,
  resolveAuthzOptions,
} from "@janikgeist/nexus-authz";
import { NotificationsClient } from "../../src/notifications/notifications.client";

describe("NotificationsClient", () => {
  let client: NotificationsClient;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    client = new NotificationsClient(
      new DelegationTokenService(
        resolveAuthzOptions({ serviceName: "nexus-todos" }),
      ),
    );
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("posts a notification with a delegation token, timeout signal, and the full contract shape", async () => {
    fetchMock.mockResolvedValue({ ok: true });

    await client.send({
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      channels: ["browser", "ntfy"],
      title: "Todos due today",
      body: "You have 2 open todos due or overdue.",
      contextKey: "todos-daily-reminder",
      data: { dueToday: 1, overdue: 1 },
      channelOverrides: { ntfy: { tags: ["warning"], priority: 4 } },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/internal/notifications");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toMatch(
      /^Bearer /,
    );
    // The request must be bounded by a timeout.
    expect(init.signal).toBeInstanceOf(AbortSignal);

    // Contract shape expected by nexus-notifications' SendNotificationDto.
    expect(JSON.parse(init.body as string)).toEqual({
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
    });
  });

  it("omits optional fields when not provided", async () => {
    fetchMock.mockResolvedValue({ ok: true });

    await client.send({
      recipientUserId: "u",
      channels: ["ntfy"],
      title: "t",
      body: "b",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("contextKey");
    expect(parsed).not.toHaveProperty("data");
    expect(parsed).not.toHaveProperty("channelOverrides");
  });

  it("throws when the notifications service responds non-2xx", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "boom",
    });

    await expect(
      client.send({
        recipientUserId: "u",
        channels: ["ntfy"],
        title: "t",
        body: "b",
      }),
    ).rejects.toThrow(/500/);
  });
});

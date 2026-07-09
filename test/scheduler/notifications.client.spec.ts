import { NotificationsClient } from "../../src/scheduler/notifications.client";

describe("NotificationsClient", () => {
  let client: NotificationsClient;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    client = new NotificationsClient();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("posts a browser notification with a delegation token and a timeout signal", async () => {
    fetchMock.mockResolvedValue({ ok: true });

    await client.sendReminder({
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      title: "Todos due today",
      body: "You have 2 open todos due or overdue.",
      count: 2,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/internal/notifications");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toMatch(
      /^Bearer /,
    );
    // 6.1: the request must be bounded by a timeout.
    expect(init.signal).toBeInstanceOf(AbortSignal);

    // Contract shape expected by nexus-notifications' SendNotificationDto.
    expect(JSON.parse(init.body as string)).toMatchObject({
      recipientType: "user",
      recipientUserId: "11111111-1111-1111-1111-111111111111",
      channels: ["browser", "ntfy"],
      message: {
        title: "Todos due today",
        body: "You have 2 open todos due or overdue.",
      },
      contextKey: "todos-daily-reminder",
      data: { count: 2 },
    });
  });

  it("throws when the notifications service responds non-2xx", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "boom",
    });

    await expect(
      client.sendReminder({
        recipientUserId: "u",
        title: "t",
        body: "b",
        count: 1,
      }),
    ).rejects.toThrow(/500/);
  });
});

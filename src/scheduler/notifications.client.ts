import { Injectable, Logger } from "@nestjs/common";
import * as jwt from "jsonwebtoken";

const NOTIFICATIONS_URL =
  process.env["NOTIFICATIONS_URL"] ?? "http://nexus-notifications:3000";
const INTERNAL_JWT_SECRET = process.env["INTERNAL_JWT_SECRET"] ?? "";
const INTERNAL_JWT_ISSUER =
  process.env["INTERNAL_JWT_ISSUER"] ?? "http://auth.localhost";
const REQUEST_TIMEOUT_MS = Number.parseInt(
  process.env["NOTIFICATIONS_TIMEOUT_MS"] ?? "5000",
  10,
);

export interface ReminderNotification {
  recipientUserId: string;
  title: string;
  body: string;
  count: number;
}

@Injectable()
export class NotificationsClient {
  private readonly logger = new Logger(NotificationsClient.name);

  async sendReminder(notification: ReminderNotification): Promise<void> {
    const res = await fetch(`${NOTIFICATIONS_URL}/internal/notifications`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token()}`,
      },
      body: JSON.stringify({
        recipientType: "user",
        recipientUserId: notification.recipientUserId,
        channels: ["browser", "ntfy"],
        message: { title: notification.title, body: notification.body },
        contextKey: "todos-daily-reminder",
        data: { count: notification.count },
      }),
      // Bound the call so a slow/stuck notifications service can't stall the
      // whole (sequential) reminder batch.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `nexus-notifications responded ${res.status}: ${text.slice(0, 200)}`,
      );
    }
  }

  private token(): string {
    return jwt.sign({ caller: "nexus-todos" }, INTERNAL_JWT_SECRET, {
      algorithm: "HS256",
      issuer: INTERNAL_JWT_ISSUER,
      expiresIn: 60,
    });
  }
}

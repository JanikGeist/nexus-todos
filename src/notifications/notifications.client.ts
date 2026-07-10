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

@Injectable()
export class NotificationsClient {
  private readonly logger = new Logger(NotificationsClient.name);

  async send(notification: OutgoingNotification): Promise<void> {
    const res = await fetch(`${NOTIFICATIONS_URL}/internal/notifications`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.token()}`,
      },
      body: JSON.stringify({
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
      }),
      // Bound the call so a slow/stuck notifications service can't stall the
      // caller (e.g. the sequential reminder batch).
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

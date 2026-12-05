import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { OIDC_CONFIG } from "@nexusofconstructs/authz";
import { createTestOidc } from "@nexusofconstructs/authz/testing";
import { AmqpConnection } from "@nexusofconstructs/messaging";
import {
  createTestBroker,
  createTestDatabase,
  type TestBroker,
} from "@nexusofconstructs/testing";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";
import { PrismaService } from "../../src/prisma/prisma.service";

export const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export interface IntegrationApp {
  app: INestApplication;
  prisma: PrismaService;
  broker: TestBroker;
  /** Signed identity headers of a browser session, verified for real. */
  as(userId: string): Record<string, string>;
  close(): Promise<void>;
}

/**
 * The real app on its own migrated MySQL database and broker vhost: nothing
 * mocked but the OIDC issuer (a local test issuer the guard verifies against).
 */
export async function startApp(): Promise<IntegrationApp> {
  process.env["DATABASE_URL"] = await createTestDatabase();
  const broker = await createTestBroker();
  process.env["AMQP_URL"] = await broker.urlFor("todos");

  const oidc = await createTestOidc();
  const headers = new Map<string, Record<string, string>>();
  for (const userId of [ALICE, BOB]) {
    headers.set(
      userId,
      await oidc.headers({
        userId,
        email: `${userId.slice(0, 5)}@example.com`,
        username: userId.slice(0, 5),
        roles: ["ROLE_USER"],
      }),
    );
  }

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OIDC_CONFIG)
    .useValue(oidc.config)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  // Consumers declare their queues once the broker connection is up. Waiting
  // here keeps a short test file from closing the app mid-setup, which
  // amqp-connection-manager reports as an unhandled "Channel ended" error.
  const amqp = app.get(AmqpConnection);
  await Promise.all([
    amqp.consumeChannel.waitForConnect(),
    amqp.publishChannel.waitForConnect(),
  ]);

  return {
    app,
    prisma: app.get(PrismaService),
    broker,
    as(userId) {
      const set = headers.get(userId);
      if (!set) throw new Error(`no identity for ${userId}`);
      return set;
    },
    async close() {
      await app.close();
      await broker.close();
    },
  };
}

/** Polls `check` until it stops throwing (consumers attach asynchronously). */
export async function eventually<T>(
  check: () => Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

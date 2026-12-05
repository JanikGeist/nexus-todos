import { createTestDatabase, migrationDrift } from "@nexusofconstructs/testing";

describe("migrations (MySQL 8.4)", () => {
  it("apply to an empty database", async () => {
    await expect(createTestDatabase()).resolves.toMatch(/^mysql:\/\//);
  });

  it("produce exactly schema.prisma (a model change needs a migration)", async () => {
    await expect(migrationDrift()).resolves.toBe("");
  });
});

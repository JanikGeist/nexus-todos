import type { Config } from "jest";
import base from "./jest.config";

// Needs Docker: real MySQL and RabbitMQ from @nexusofconstructs/testing.
// `npm test` keeps matching only *.spec.ts.
const config: Config = {
  ...base,
  testRegex: "test/integration/.*\\.int-spec\\.ts$",
  globalSetup: "@nexusofconstructs/testing/global-setup",
  globalTeardown: "@nexusofconstructs/testing/global-teardown",
  testTimeout: 60_000,
};

export default config;

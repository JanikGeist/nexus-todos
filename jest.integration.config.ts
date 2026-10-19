import type { Config } from "jest";
import base from "./jest.config";

// Needs Docker: real MySQL and RabbitMQ from @janikgeist/nexus-testing.
// `npm test` keeps matching only *.spec.ts.
const config: Config = {
  ...base,
  testRegex: "test/integration/.*\\.int-spec\\.ts$",
  globalSetup: "@janikgeist/nexus-testing/global-setup",
  globalTeardown: "@janikgeist/nexus-testing/global-teardown",
  testTimeout: 60_000,
};

export default config;

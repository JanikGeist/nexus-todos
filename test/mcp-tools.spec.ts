import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { mockDeep } from "jest-mock-extended";
import {
  checkMcpToolGuards,
  checkMcpToolsInDocument,
  type OpenApiDocumentLike,
} from "@janikgeist/nexus-authz/mcp";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import { TodosController } from "../src/todos/todos.controller";
import { LabelsController } from "../src/labels/labels.controller";
import { RecurringController } from "../src/recurring/recurring.controller";

// nexus-mcp turns every @McpTool route into a tool for AI clients. This fails
// CI on admin/internal routes, unconstrained path params, write tools with the
// read scope and tools behind AdminGuard/ServiceTokenGuard.
describe("MCP tools", () => {
  let app: INestApplication;
  let document: OpenApiDocumentLike;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(mockDeep<PrismaService>())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    ) as unknown as OpenApiDocumentLike;
  });

  // Closing waits up to 20 s for the messaging module's pending broker connect (the
  // broker is unreachable in tests), which can outlast Jest's 5 s default.
  afterAll(async () => {
    await app.close();
  }, 30_000);

  type McpExt = {
    name: string;
    description?: string;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
  const mcpOperations = () =>
    Object.values(document.paths).flatMap((item) =>
      Object.values(item)
        .filter((op) => op && typeof op === "object" && "x-mcp" in op)
        .map((op) => {
          const x = (op as unknown as { "x-mcp": McpExt })["x-mcp"];
          return { name: x.name, x };
        }),
    );

  it("exposes the read tools, the todo write tools and the deletes as sensitive tools", () => {
    const tools = Object.entries(document.paths).flatMap(([path, item]) =>
      Object.entries(item)
        .filter(([, op]) => op && typeof op === "object" && "x-mcp" in op)
        .map(
          ([method, op]) =>
            `${method.toUpperCase()} ${path} ${(op as { "x-mcp": { name: string } })["x-mcp"].name}`,
        ),
    );
    expect(tools.sort()).toEqual([
      "DELETE /{id} delete",
      "GET / list",
      "GET /labels labels",
      "GET /{id} get",
      "PATCH /{id}/fields update",
      "POST / create",
      "POST /batch-delete delete_many",
      "POST /{id}/complete complete",
      "POST /{id}/description/clear clear_description",
      "POST /{id}/uncomplete uncomplete",
    ]);
  });

  it("puts every write tool behind todos:write with hints for the client", () => {
    const extension = (path: string, method: string) =>
      (document.paths[path] as Record<string, { "x-mcp"?: unknown }>)[method]?.[
        "x-mcp"
      ];
    expect(extension("/", "post")).toMatchObject({ scope: "todos:write" });
    expect(extension("/{id}/fields", "patch")).toMatchObject({
      scope: "todos:write",
      destructiveHint: true,
      idempotentHint: true,
    });
    expect(extension("/{id}/complete", "post")).toMatchObject({
      scope: "todos:write",
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(extension("/{id}/uncomplete", "post")).toMatchObject({
      scope: "todos:write",
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(extension("/{id}", "patch")).toBeUndefined();
    expect(extension("/{id}/description/clear", "post")).toMatchObject({
      scope: "todos:write",
      sensitive: true,
      preview: {
        path: "/api/todos/{id}",
        title: "title",
        details: ["description", "dueDate"],
      },
      destructiveHint: true,
      idempotentHint: true,
    });
    expect(extension("/{id}", "delete")).toMatchObject({
      scope: "todos:write",
      sensitive: true,
      preview: {
        path: "/api/todos/{id}",
        title: "title",
        details: ["dueDate"],
      },
      destructiveHint: true,
    });
  });

  it("sets sensible hints on every tool", () => {
    const hints = Object.fromEntries(
      mcpOperations().map(({ name, x }) => [
        name,
        [x.destructiveHint, x.idempotentHint],
      ]),
    );
    expect(hints).toMatchObject({
      list: [undefined, undefined],
      get: [undefined, undefined],
      labels: [undefined, undefined],
      create: [undefined, undefined],
      update: [true, true],
      complete: [false, true],
      uncomplete: [false, true],
      clear_description: [true, true],
      delete: [true, true],
      delete_many: [true, false],
    });
  });

  it("names tools in descriptions with underscores, and only tools that exist", () => {
    const ops = mcpOperations();
    const own = new Set(ops.map(({ name }) => `todos_${name}`));
    const foreign = new Set(["meals_shopping_add", "nexus_whoami"]);
    for (const { name, x } of ops) {
      const text = x.description ?? "";
      expect(text).not.toMatch(/\b(todos|meals|vacations|nexus)\.[a-z_]+/);
      for (const ref of text.match(
        /\b(?:todos|meals|vacations|nexus)_[a-z_]+/g,
      ) ?? []) {
        expect([name, ref, own.has(ref) || foreign.has(ref)]).toEqual([
          name,
          ref,
          true,
        ]);
      }
    }
  });

  it("passes the nexus-authz MCP checks", () => {
    expect(checkMcpToolsInDocument(document)).toEqual([]);
    expect(
      checkMcpToolGuards([
        TodosController,
        LabelsController,
        RecurringController,
      ]),
    ).toEqual([]);
  });
});

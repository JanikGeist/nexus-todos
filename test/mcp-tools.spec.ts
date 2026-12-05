import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { mockDeep } from "jest-mock-extended";
import {
  checkMcpToolGuards,
  checkMcpToolsInDocument,
  type OpenApiDocumentLike,
} from "@nexusofconstructs/authz/mcp";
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
      "DELETE /labels/{id} label_delete",
      "DELETE /recurring/{id} recurring_delete",
      "DELETE /{id} delete",
      "GET / list",
      "GET /labels labels",
      "GET /labels/{id} label_get",
      "GET /recurring recurring_list",
      "GET /recurring/{id} recurring_get",
      "GET /{id} get",
      "PATCH /labels/{id} label_rename",
      "PATCH /{id}/fields update",
      "POST / create",
      "POST /batch-delete delete_many",
      "POST /labels label_create",
      "POST /recurring recurring_create",
      "POST /recurring/{id}/pause recurring_pause",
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

  it("gates the label and recurring tools: writes behind todos:write, the destructive ones behind an approval with a preview", () => {
    const extension = (path: string, method: string) =>
      (document.paths[path] as Record<string, { "x-mcp"?: unknown }>)[method]?.[
        "x-mcp"
      ];
    expect(extension("/labels", "post")).toMatchObject({
      scope: "todos:write",
    });
    expect(extension("/labels/{id}", "patch")).toMatchObject({
      scope: "todos:write",
    });
    expect(extension("/recurring", "post")).toMatchObject({
      scope: "todos:write",
    });
    expect(extension("/labels/{id}", "delete")).toMatchObject({
      scope: "todos:write",
      sensitive: true,
      preview: {
        path: "/api/todos/labels/{id}",
        title: "name",
        details: ["todoCount", "recurringTodoCount"],
      },
    });
    for (const [path, method] of [
      ["/recurring/{id}/pause", "post"],
      ["/recurring/{id}", "delete"],
    ] as const) {
      expect(extension(path, method)).toMatchObject({
        scope: "todos:write",
        sensitive: true,
        preview: { path: "/api/todos/recurring/{id}", title: "title" },
        destructiveHint: true,
        idempotentHint: true,
      });
    }
    // The web app's PATCH carries many fields and is not a tool.
    expect(extension("/recurring/{id}", "patch")).toBeUndefined();
    // Every preview path is itself a GET tool (the mcp-gate lets only tools through).
    const getPaths = new Set(
      Object.entries(document.paths)
        .filter(([, item]) => (item as Record<string, unknown>).get)
        .filter(([path]) => (extension(path, "get") as unknown) !== undefined)
        .map(([path]) => `/api/todos${path}`),
    );
    for (const [path, item] of Object.entries(document.paths)) {
      for (const op of Object.values(item)) {
        const x = (op as { "x-mcp"?: { preview?: { path: string } } })?.[
          "x-mcp"
        ];
        if (x?.preview) {
          expect([
            path,
            getPaths.has(x.preview.path.replace("{ids}", "{id}")),
          ]).toEqual([path, true]);
        }
      }
    }
  });

  it("carries the recurrence rule in the create tool's schema", () => {
    const schemas = (
      document as unknown as {
        components: {
          schemas: Record<
            string,
            { properties: Record<string, Record<string, unknown>> }
          >;
        };
      }
    ).components.schemas;
    const p = schemas.CreateRecurringTodoDto!.properties;
    expect(p.frequency!.enum).toEqual(["DAILY", "WEEKLY", "MONTHLY"]);
    expect(p.byWeekday!.items).toMatchObject({ minimum: 0, maximum: 6 });
    expect(p.interval!).toMatchObject({ minimum: 1, maximum: 365 });
    expect(p.dayOfMonth!).toMatchObject({ minimum: 1, maximum: 31 });
    expect(p.startDate!.format).toBe("date");
    expect(p.endDate!.format).toBe("date");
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
      label_create: [undefined, undefined],
      label_get: [undefined, undefined],
      label_rename: [true, true],
      label_delete: [true, true],
      recurring_list: [undefined, undefined],
      recurring_get: [undefined, undefined],
      recurring_create: [undefined, undefined],
      recurring_pause: [true, true],
      recurring_delete: [true, true],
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

  type Schema = {
    $ref?: string;
    type?: string;
    items?: Schema;
    properties?: Record<string, unknown>;
  };
  /** The schema (a list's item schema) describes named fields, so it is not an empty object. */
  const hasProperties = (schema: Schema): boolean => {
    const components = (
      document as unknown as { components: { schemas: Record<string, Schema> } }
    ).components.schemas;
    const resolved = schema.$ref
      ? components[schema.$ref.replace("#/components/schemas/", "")]
      : schema;
    if (!resolved) return false;
    if (resolved.type === "array")
      return !!resolved.items && hasProperties(resolved.items);
    return Object.keys(resolved.properties ?? {}).length > 0;
  };

  // nexus-mcp derives each tool's outputSchema from the 200/201 JSON response
  // (TKT-180); a route without one has no result schema, so no structured result.
  it("declares a JSON response schema with fields on every tool route that has a body", () => {
    const missing: string[] = [];
    for (const [path, item] of Object.entries(document.paths)) {
      for (const [method, op] of Object.entries(item)) {
        const operation = op as {
          "x-mcp"?: unknown;
          responses?: Record<
            string,
            { content?: Record<string, { schema?: Schema }> }
          >;
        };
        if (!operation?.["x-mcp"]) continue;
        const responses = operation.responses ?? {};
        if ("204" in responses) continue;
        const ok = responses["200"] ?? responses["201"];
        const schema = ok?.content?.["application/json"]?.schema;
        if (!schema || !hasProperties(schema))
          missing.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(missing).toEqual([]);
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

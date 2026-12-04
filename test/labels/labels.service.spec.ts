import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type Label } from "@prisma/client";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { LabelsService } from "../../src/labels/labels.service";
import { PrismaService } from "../../src/prisma/prisma.service";

function makeLabel(overrides: Partial<Label> = {}): Label {
  return {
    id: "label-1",
    ownerUserId: "user-1",
    name: "Work",
    color: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function uniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique", {
    code: "P2002",
    clientVersion: "5.22.0",
  });
}

describe("LabelsService", () => {
  let service: LabelsService;
  let prisma: DeepMockProxy<PrismaService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new LabelsService(prisma);
  });

  describe("create", () => {
    it("creates a label owned by the user", async () => {
      const label = makeLabel();
      prisma.label.create.mockResolvedValue(label);

      const result = await service.create("user-1", { name: "Work" });

      expect(prisma.label.create).toHaveBeenCalledWith({
        data: { ownerUserId: "user-1", name: "Work", color: null },
      });
      expect(result).toEqual(label);
    });

    it("maps a unique violation to ConflictException", async () => {
      prisma.label.create.mockRejectedValue(uniqueError());
      await expect(service.create("user-1", { name: "Work" })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe("get", () => {
    it("returns the label with how many todos and recurring todos use it", async () => {
      prisma.label.findUnique.mockResolvedValue({
        ...makeLabel(),
        _count: { todos: 3, recurringTodos: 1 },
      } as never);
      const result = await service.get("user-1", "label-1");
      expect(result).toMatchObject({
        id: "label-1",
        name: "Work",
        todoCount: 3,
        recurringTodoCount: 1,
      });
      expect(result).not.toHaveProperty("_count");
    });

    it("throws NotFoundException when the label belongs to another user", async () => {
      prisma.label.findUnique.mockResolvedValue({
        ...makeLabel({ ownerUserId: "other" }),
        _count: { todos: 0, recurringTodos: 0 },
      } as never);
      await expect(service.get("user-1", "label-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("update", () => {
    it("throws NotFoundException when the label belongs to another user", async () => {
      prisma.label.findUnique.mockResolvedValue(
        makeLabel({ ownerUserId: "other" }),
      );
      await expect(
        service.update("user-1", "label-1", { name: "X" }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("assertOwnedLabels", () => {
    it("returns the deduped ids when all are owned", async () => {
      prisma.label.count.mockResolvedValue(2);
      const result = await service.assertOwnedLabels("user-1", ["a", "b", "a"]);
      expect(result).toEqual(["a", "b"]);
      expect(prisma.label.count).toHaveBeenCalledWith({
        where: { id: { in: ["a", "b"] }, ownerUserId: "user-1" },
      });
    });

    it("returns empty without querying when no ids given", async () => {
      const result = await service.assertOwnedLabels("user-1", []);
      expect(result).toEqual([]);
      expect(prisma.label.count).not.toHaveBeenCalled();
    });

    it("throws BadRequest when an id is unknown or not owned", async () => {
      prisma.label.count.mockResolvedValue(1);
      await expect(
        service.assertOwnedLabels("user-1", ["a", "b"]),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

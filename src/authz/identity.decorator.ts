import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { Identity } from "./identity";

export const CurrentIdentity = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Identity => {
    const req = ctx
      .switchToHttp()
      .getRequest<Request & { identity: Identity }>();
    return req.identity;
  },
);

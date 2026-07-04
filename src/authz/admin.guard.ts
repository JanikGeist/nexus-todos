import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import type { Identity } from "./identity";
import { isAdmin } from "./identity";
import { ForwardedIdentityGuard } from "./forwarded-identity.guard";

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly identityGuard: ForwardedIdentityGuard) {}

  canActivate(ctx: ExecutionContext): boolean {
    this.identityGuard.canActivate(ctx);

    const req = ctx
      .switchToHttp()
      .getRequest<Request & { identity: Identity }>();
    if (!isAdmin(req.identity)) {
      throw new ForbiddenException("ROLE_ADMIN required");
    }

    return true;
  }
}

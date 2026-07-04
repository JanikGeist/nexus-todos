import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { Request } from "express";

@Injectable()
export class DelegationGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();

    const auth = req.headers["authorization"];
    if (!auth || !auth.startsWith("Bearer ")) {
      throw new UnauthorizedException("Missing bearer token");
    }
    const token = auth.slice(7);

    const secret = process.env["INTERNAL_JWT_SECRET"];
    if (!secret)
      throw new UnauthorizedException("Internal JWT secret not configured");

    const issuer =
      process.env["INTERNAL_JWT_ISSUER"] ?? "http://auth.localhost";
    const allowedCallers = (process.env["ALLOWED_CALLERS"] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    let payload: { caller?: string };
    try {
      payload = jwt.verify(token, secret, {
        algorithms: ["HS256"],
        issuer,
        clockTolerance: 30,
      }) as { caller?: string };
    } catch {
      throw new UnauthorizedException("Invalid delegation token");
    }

    if (
      allowedCallers.length > 0 &&
      !allowedCallers.includes(payload.caller ?? "")
    ) {
      throw new ForbiddenException(
        `Caller "${payload.caller ?? ""}" is not allowed`,
      );
    }

    return true;
  }
}

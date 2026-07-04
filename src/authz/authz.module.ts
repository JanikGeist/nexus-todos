import { Module } from "@nestjs/common";
import { ForwardedIdentityGuard } from "./forwarded-identity.guard";
import { AdminGuard } from "./admin.guard";
import { DelegationGuard } from "./delegation.guard";

@Module({
  providers: [ForwardedIdentityGuard, AdminGuard, DelegationGuard],
  exports: [ForwardedIdentityGuard, AdminGuard, DelegationGuard],
})
export class AuthzModule {}

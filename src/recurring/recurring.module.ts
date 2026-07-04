import { Module } from "@nestjs/common";
import { RecurringController } from "./recurring.controller";
import { RecurringService } from "./recurring.service";
import { AuthzModule } from "../authz/authz.module";
import { LabelsModule } from "../labels/labels.module";

@Module({
  imports: [AuthzModule, LabelsModule],
  controllers: [RecurringController],
  providers: [RecurringService],
})
export class RecurringModule {}

import { Module } from "@nestjs/common";
import { RecurringController } from "./recurring.controller";
import { RecurringService } from "./recurring.service";
import { AuthzModule } from "../authz/authz.module";
import { LabelsModule } from "../labels/labels.module";
import { SchedulerModule } from "../scheduler/scheduler.module";

@Module({
  imports: [AuthzModule, LabelsModule, SchedulerModule],
  controllers: [RecurringController],
  providers: [RecurringService],
})
export class RecurringModule {}

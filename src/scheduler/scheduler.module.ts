import { Module } from "@nestjs/common";
import { MaterializerService } from "./materializer.service";
import { ReminderService } from "./reminder.service";
import { NotificationsClient } from "./notifications.client";

@Module({
  providers: [MaterializerService, ReminderService, NotificationsClient],
  exports: [MaterializerService],
})
export class SchedulerModule {}

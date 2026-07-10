import { Module } from "@nestjs/common";
import { MaterializerService } from "./materializer.service";
import { ReminderService } from "./reminder.service";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [NotificationsModule],
  providers: [MaterializerService, ReminderService],
  exports: [MaterializerService],
})
export class SchedulerModule {}

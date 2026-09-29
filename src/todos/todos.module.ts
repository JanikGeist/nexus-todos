import { Module } from "@nestjs/common";
import { TodosController } from "./todos.controller";
import { TodosService } from "./todos.service";
import { LabelsModule } from "../labels/labels.module";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [LabelsModule, NotificationsModule],
  controllers: [TodosController],
  providers: [TodosService],
})
export class TodosModule {}

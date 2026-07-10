import { Module } from "@nestjs/common";
import { TodosController } from "./todos.controller";
import { TodosService } from "./todos.service";
import { AuthzModule } from "../authz/authz.module";
import { LabelsModule } from "../labels/labels.module";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [AuthzModule, LabelsModule, NotificationsModule],
  controllers: [TodosController],
  providers: [TodosService],
})
export class TodosModule {}

import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { AuthzModule } from "@janikgeist/nexus-authz";
import { PrismaModule } from "./prisma/prisma.module";
import { LabelsModule } from "./labels/labels.module";
import { TodosModule } from "./todos/todos.module";
import { RecurringModule } from "./recurring/recurring.module";
import { SchedulerModule } from "./scheduler/scheduler.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthzModule.forRoot({ serviceName: "nexus-todos" }),
    LabelsModule,
    TodosModule,
    RecurringModule,
    SchedulerModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

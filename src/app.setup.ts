import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import {
  applyRuntimeDefaults,
  ProblemDetailsFilter,
  problemValidationExceptionFactory,
} from "@nexusofconstructs/http";
import { setupOpenApi } from "@nexusofconstructs/http/swagger";

/**
 * Everything main.ts sets up on the app besides listening, so the e2e tests
 * run against the same pipeline as production.
 */
export function configureApp(app: INestApplication): void {
  applyRuntimeDefaults(app);
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: problemValidationExceptionFactory,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle("nexus-todos API")
    .setDescription(
      "Daily todo tracking — todos, labels, severity ranking, recurring todos, reminders",
    )
    .setVersion("1.0")
    .addServer("/api/todos")
    .build();
  setupOpenApi(app, SwaggerModule.createDocument(app, swaggerConfig));
}

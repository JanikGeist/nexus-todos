-- Widen title columns from the Prisma default VARCHAR(191) to VARCHAR(255)
-- so they match the DTO validation ceiling (@MaxLength(255)).
ALTER TABLE `todos` MODIFY `title` VARCHAR(255) NOT NULL;
ALTER TABLE `recurring_todos` MODIFY `title` VARCHAR(255) NOT NULL;

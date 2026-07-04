-- CreateTable
CREATE TABLE `todos` (
    `id` VARCHAR(191) NOT NULL,
    `owner_user_id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `due_date` DATE NULL,
    `priority` INTEGER NOT NULL DEFAULT 2,
    `status` VARCHAR(191) NOT NULL DEFAULT 'OPEN',
    `completed_at` DATETIME(3) NULL,
    `recurring_todo_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `todos_owner_user_id_due_date_idx`(`owner_user_id`, `due_date`),
    INDEX `todos_owner_user_id_status_idx`(`owner_user_id`, `status`),
    UNIQUE INDEX `todos_recurring_todo_id_due_date_key`(`recurring_todo_id`, `due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurring_todos` (
    `id` VARCHAR(191) NOT NULL,
    `owner_user_id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `priority` INTEGER NOT NULL DEFAULT 2,
    `frequency` VARCHAR(191) NOT NULL,
    `interval` INTEGER NOT NULL DEFAULT 1,
    `by_weekday` VARCHAR(191) NULL,
    `day_of_month` INTEGER NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `last_materialized_date` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recurring_todos_owner_user_id_idx`(`owner_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `labels` (
    `id` VARCHAR(191) NOT NULL,
    `owner_user_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `color` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `labels_owner_user_id_idx`(`owner_user_id`),
    UNIQUE INDEX `labels_owner_user_id_name_key`(`owner_user_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `todo_labels` (
    `todo_id` VARCHAR(191) NOT NULL,
    `label_id` VARCHAR(191) NOT NULL,

    INDEX `todo_labels_label_id_idx`(`label_id`),
    PRIMARY KEY (`todo_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurring_todo_labels` (
    `recurring_todo_id` VARCHAR(191) NOT NULL,
    `label_id` VARCHAR(191) NOT NULL,

    INDEX `recurring_todo_labels_label_id_idx`(`label_id`),
    PRIMARY KEY (`recurring_todo_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `todos` ADD CONSTRAINT `todos_recurring_todo_id_fkey` FOREIGN KEY (`recurring_todo_id`) REFERENCES `recurring_todos`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `todo_labels` ADD CONSTRAINT `todo_labels_todo_id_fkey` FOREIGN KEY (`todo_id`) REFERENCES `todos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `todo_labels` ADD CONSTRAINT `todo_labels_label_id_fkey` FOREIGN KEY (`label_id`) REFERENCES `labels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_todo_labels` ADD CONSTRAINT `recurring_todo_labels_recurring_todo_id_fkey` FOREIGN KEY (`recurring_todo_id`) REFERENCES `recurring_todos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_todo_labels` ADD CONSTRAINT `recurring_todo_labels_label_id_fkey` FOREIGN KEY (`label_id`) REFERENCES `labels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


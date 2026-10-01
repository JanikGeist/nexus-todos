-- CreateTable
CREATE TABLE `outbox_messages` (
    `id` CHAR(36) NOT NULL,
    `exchange` VARCHAR(64) NOT NULL,
    `routing_key` VARCHAR(255) NOT NULL,
    `payload` JSON NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sent_at` DATETIME(3) NULL,

    INDEX `outbox_messages_sent_at_created_at_idx`(`sent_at`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


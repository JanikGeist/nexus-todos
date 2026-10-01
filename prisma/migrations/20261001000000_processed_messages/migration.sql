-- CreateTable
CREATE TABLE `processed_messages` (
    `message_id` CHAR(36) NOT NULL,
    `consumer` VARCHAR(255) NOT NULL,
    `processed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `processed_messages_processed_at_idx`(`processed_at`),
    PRIMARY KEY (`message_id`, `consumer`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


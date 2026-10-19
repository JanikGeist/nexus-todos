-- AlterTable
ALTER TABLE `outbox_messages` ADD COLUMN `last_attempt_at` DATETIME(3) NULL;

-- Until now every failed publish counted, a broker outage included. Unsent
-- messages start over, so none is parked for failures that no longer count.
UPDATE `outbox_messages` SET `attempts` = 0 WHERE `sent_at` IS NULL;

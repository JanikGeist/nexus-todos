-- The morning reminder reads every user's open todos due today or earlier,
-- ordered by due date and priority: served by (status, due_date, priority DESC)
-- instead of a full scan and filesort. The overdue count on completion reads
-- (owner_user_id, status, due_date), which replaces (owner_user_id, status).
-- labels_owner_user_id_idx is a prefix of the unique (owner_user_id, name).
-- Each table is changed in one ALTER: secondary index changes run in place
-- without blocking reads or writes.
ALTER TABLE `todos`
    ADD INDEX `todos_owner_user_id_status_due_date_idx`(`owner_user_id`, `status`, `due_date`),
    ADD INDEX `todos_status_due_date_priority_idx`(`status`, `due_date`, `priority` DESC),
    DROP INDEX `todos_owner_user_id_status_idx`;

ALTER TABLE `labels` DROP INDEX `labels_owner_user_id_idx`;

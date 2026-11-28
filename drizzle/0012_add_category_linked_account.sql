ALTER TABLE `categories` ADD `linked_account_id` integer REFERENCES accounts(id);--> statement-breakpoint
ALTER TABLE `categories` ADD `linked_from` text;--> statement-breakpoint
ALTER TABLE `categories` ADD `linked_offset` integer DEFAULT 0 NOT NULL;
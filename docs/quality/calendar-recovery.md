# Interrupted calendar recovery

Calendar mutations are serialized by a unique, non-expiring lock. A database error or process interruption retains the lock intentionally. Do not add TTL expiry or remove a lock while any writer could still be running.

1. Stop all application instances and other calendar writers. Verify the exact database and calendar key. Back up affected collections.
2. From frontend, use the target database configuration and run `CONFIRM_OFFLINE_CALENDAR_REPAIR=true node scripts/reconcile-calendar.mjs CALENDAR_KEY`. This is a read-only report.
3. Review the affected appointment and slot records, including any cancellation or reschedule interrupted outside a booking claim. Check for overlapping appointments; resolve inconsistencies manually before proceeding.
4. With all writers still stopped, repeat with `--apply`. Existing matching appointments retain their slots; absent or canceled appointments release their claims. The lock is removed only after successful reconciliation.
5. Restart and validate booking/cancellation. Preserve the repair output in the NCR evidence.

This is an operator-assisted recovery procedure, not automatic recovery. Never use production for test execution.

// Values that mirror the Postgres enums in 0001_init.sql. Change both together.
export const STAGES = ["new", "contacted", "replied", "meeting", "partner", "declined"] as const;
export const THREAD_STATUSES = ["open", "waiting", "done"] as const;

// Postgres unique_violation: the row is already there.
export const DUPLICATE = "23505";

// How long a notification-address confirmation link works.
export const CONFIRM_LINK_HOURS = 24;

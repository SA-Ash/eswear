# Backups & restore

**Production.** MongoDB Atlas continuous cloud backup with point-in-time restore. To configure: Atlas → Cluster → Backup:

- **Continuous backup:** on, with a 7-day point-in-time window.
- **Snapshots:** daily, kept 30 days; weekly, kept 12 weeks; monthly, kept 12 months.
- **Snapshot region:** a second region (Mumbai cluster → Hyderabad snapshots).

Redis holds only caches, queues and rate-limit counters. Losing it loses nothing durable, because the outbox re-dispatches unsent events. Uploaded files (S3) need bucket versioning on, plus a lifecycle rule that keeps old versions for 30 days.

## Logical backups (any environment)

```bash
pnpm db:backup                     # → backups/eswear-<UTC timestamp>.archive.gz (git-ignored)
pnpm db:backup -- /some/other/dir
MONGO_URL="mongodb+srv://…" pnpm db:backup
```

Take one before every risky migration, in addition to Atlas. Without `mongodump` on the machine, the scripts use the tools inside the dev Mongo container (`MONGO_TOOLS=docker`).

## Restore drill (quarterly, and after any backup change)

```bash
pnpm db:restore-test -- backups/eswear-20261022T112825Z.archive.gz
```

This restores into a scratch database `<db>_restore_check`, compares document and index counts for every collection with the live database, then drops the scratch copy. It prints `Restore verified` and exits 0 when everything matches. On a busy database, counts can drift from writes made after the backup; run the drill against a quiet copy, or judge the per-collection report.

**Last drill:** 2026-10-22, on the dev DB. All 36 collections matched on documents and indexes.

For Atlas, also test a point-in-time restore into a new cluster once a quarter. Point the drill script at it with `MONGO_URL=<new cluster>`, giving the original archive, to compare.

## Real recovery

1. **Stop writes.** Scale the API and worker to 0, or switch on maintenance mode at the load balancer.
2. **Restore.**
   - Atlas: restore to a point in time just before the incident, **into a new cluster**, never over the live one.
   - From an archive: `mongorestore --uri=<target> --archive=<file> --gzip --drop`.
3. **Check.** Run the drill comparison, and check the latest orders and payments against the Razorpay dashboard.
4. **Switch over.** Point `MONGO_URL` at the restored cluster, then start the worker first and the API second.
5. **Reconcile.** For orders paid in the gap, replay webhooks from the Razorpay dashboard. Duplicates are harmless.

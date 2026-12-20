# RelayGrid Firestore Security Specification

## 1. Data Invariants

1. **Strict Owner Isolation**: Every document across `projects`, `agents`, `tasks`, `tasks/{taskId}/updates`, and `webhookLogs` is strictly owned by `ownerId == request.auth.uid` with `request.auth.token.email_verified == true`. No cross-user reads, lists, or writes are permitted.
2. **Relational Parent Integrity**: A `Task` cannot be created unless its referenced `/projects/{projectId}` exists and is owned by `request.auth.uid`. A `TaskUpdate` cannot be read, listed, created, or deleted unless its parent `/tasks/{taskId}` exists and is owned by `request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `projectId`, `taskId`, `taskKey`, and `createdAt` are immutable after creation. Every `create` mandates `createdAt == request.time`; every `update` mandates `updatedAt == request.time`.
4. **Terminal Project Archival**: Once a `Project` reaches `status == 'archived'`, no subsequent updates are allowed.
5. **Append-Only Audit Logs**: `tasks/{taskId}/updates` and `webhookLogs` forbid `update` operations entirely.
6. **Strict Schema & Bounds**: Every string enforces `maxLength`, every enum validates against an allowlist, `subtasks` is bounded to `<= 20` items with shape validation, and every create/update rejects unknown shadow fields via `hasOnly()`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Create**: Creating a `Project` with `ownerId: "victim_uid"` while authenticated as `attacker_uid` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection**: Creating a `Task` with an extra undeclared field `isAdmin: true` -> `PERMISSION_DENIED`.
3. **Orphaned Task Creation**: Creating a `Task` referencing a non-existent or foreign `projectId: "foreign_proj"` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: Attempting any write with `email_verified: false` -> `PERMISSION_DENIED`.
5. **ID Poisoning**: Writing to `/projects/` with an invalid or >128-char ID containing spaces or path characters -> `PERMISSION_DENIED`.
6. **Timestamp Forgery**: Creating a `Project` with a client-forged `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
7. **Ownership Hijack on Update**: Updating an existing `Task` to change `ownerId` or `projectId` -> `PERMISSION_DENIED`.
8. **Value Poisoning on Allowed Update Key**: Updating `Task.progress` to `999` or `"100%"` -> `PERMISSION_DENIED`.
9. **Terminal State Mutation**: Updating a `Project` whose existing `status` is `'archived'` -> `PERMISSION_DENIED`.
10. **Subtask Array Overflow**: Updating `Task.subtasks` with 25 items (> 20 limit) or malformed element types -> `PERMISSION_DENIED`.
11. **Audit Log Tampering**: Issuing an `update` on `/webhookLogs/{logId}` or `/tasks/{taskId}/updates/{updateId}` -> `PERMISSION_DENIED`.
12. **Unscoped List Scraping**: Querying `collection('tasks')` without `where('ownerId', '==', request.auth.uid)` -> `PERMISSION_DENIED`.

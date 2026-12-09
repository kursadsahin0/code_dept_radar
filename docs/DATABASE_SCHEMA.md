# Code Debt Radar — Database Schema


> **Implementation status (Phase 04).** The schema that is actually migrated lives in `packages/db/prisma/schema.prisma` (migration `20261207122404_init`) and is the source of truth. It implements the foundation subset of this design with the names requested for that phase: `OrganizationMember` (called `Membership` below), `Analysis` (`AnalysisRun`), `AnalysisIssue` (`Issue`), plus `Notification` and a `RateLimit` table for auth rate limiting. `User`, `Account` and `Session` are used by the Google sign-in flow (`Account` links the Firebase uid as `google.com` and stores no credentials; `Session.activeOrganizationId` records the selected organization). The former Better Auth table `verification_tokens` and the password and token columns of `accounts` were removed in migration `20261209152557_drop_legacy_auth_tables`. `Organization.personalOwnerId` is unique, which makes personal-workspace creation idempotent. Models listed below but not yet migrated (teams, git installations, uploads, configs, file metrics, audit log, billing) arrive with the phases that need them.

> Status: **Draft for approval (Phase 01)** · Last updated: 2026-12-07
> Database: PostgreSQL 16+ · ORM: Prisma 7 · Related: [SYSTEM_ARCHITECTURE §5](./SYSTEM_ARCHITECTURE.md#5-multi-tenancy-model) · [SECURITY_PLAN](./SECURITY_PLAN.md)

## 1. Conventions

| Concern | Convention |
|---|---|
| Primary keys | `String @id @default(cuid(2))` (opaque, non-sequential). UUIDv7 is an acceptable alternative — decide once at scaffold. |
| Tenant key | Every tenant-owned table has `organizationId` with an index (usually leading a composite index). Children denormalize it. |
| Timestamps | `createdAt @default(now())`, `updatedAt @updatedAt` on mutable tables; `timestamptz` (`@db.Timestamptz(3)`). |
| Naming | Prisma models `PascalCase`, fields `camelCase`; DB tables/columns mapped to `snake_case` via `@@map`/`@map`. |
| Enums | Postgres enums for closed sets that change rarely (role, status, severity). Rule IDs are **strings**, not enums (rules are added continuously). |
| Soft delete | Only where product needs undo (`Project.archivedAt`, `Organization.deletedAt` with 30-day purge). Issues/metrics are hard-deleted by retention jobs. |
| JSON | `Json` (jsonb) only for: run summaries, rule metadata, analyzer diagnostics, config snapshots. Always validated with a Zod schema on read and write. |
| Money | Integer minor units + currency; source of truth for prices is Stripe. |
| Secrets | Never stored in plaintext. OAuth/provider tokens encrypted (AES-256-GCM envelope); API keys stored as SHA-256 hash + display prefix. |
| Deletion | `onDelete: Cascade` from Organization → everything it owns; `Restrict` where accidental cascade would be dangerous (e.g. `User` with owned orgs). |

## 2. Entity relationship overview

```
User ─┬─< Account (Auth.js)         Organization ─┬─< Membership >── User
      ├─< Session                                  ├─< Invitation
      └─< NotificationPreference                   ├─< Team ─< TeamMembership >── User        (P2)
                                                   ├─< ApiKey
                                                   ├─── Subscription ── Plan
                                                   ├─< UsageCounter
                                                   ├─< AuditLog
                                                   ├─< GitInstallation ─< Repository
                                                   └─< Project ─┬── Repository? (or uploads)
                                                                ├─< ProjectTeamAccess >── Team (P2)
                                                                ├─< SourceUpload
                                                                ├─< AnalysisConfig (versioned)
                                                                ├─< AnalysisRun ─┬─< FileMetric
                                                                │                ├─< DependencySnapshot
                                                                │                └─< RunDiagnostic
                                                                ├─< Issue ─< IssueEvent
                                                                └─< Report
Notification >── User, Organization
RuleDefinition (global catalog, synced from code)
WebhookDelivery (global, idempotency for inbound webhooks)
```

## 3. Key design decisions

### 3.1 Issue identity across runs (fingerprints)
An `Issue` row represents **one debt item over its whole lifetime**, not one detection. Identity is a **fingerprint**:

```
fingerprint = sha256(ruleId + "\0" + normalizedFilePath + "\0" + anchor)
anchor      = symbol path (e.g. "UserService.create") when available,
              else hash of normalized token window around the finding
```

Line numbers are **not** in the fingerprint, so inserting code above a function does not create a "new" issue. Unique constraint: `(projectId, fingerprint)`. Duplicate-code issues fingerprint on the sorted pair of clone locations' token hashes. File renames are handled via git rename detection on incremental runs (P1) — otherwise rename = resolve + new.

### 3.2 History without row explosion
Storing every issue for every run (`runs × issues`) grows quadratically. Instead:
- `Issue` holds current state + `firstDetectedAt/RunId`, `lastDetectedAt/RunId`.
- `IssueEvent` records lifecycle transitions only (`DETECTED`, `RESOLVED`, `REOPENED`, `STATUS_CHANGED`, `SEVERITY_CHANGED`).
- `AnalysisRun.summary` (jsonb) stores precomputed aggregates for the run (counts by category/severity/status, debt minutes, score, rating, LOC by language) → trend charts read only runs.
- `FileMetric` per run is kept for the **latest N runs** (default 10) and thinned to weekly snapshots after that by the retention job.

This answers "what was debt on date X" (from summaries), "when did this issue appear/disappear" (from events), and "what changed between two runs" (events with `runId`).

### 3.3 Personal vs team accounts
Single model: `Organization.kind = PERSONAL | TEAM`. Personal orgs are auto-created, have exactly one member (owner), and can't invite. Upgrading a personal workspace to a team = creating a team org and transferring projects (P1 feature).

### 3.4 Entitlements as data
`Plan.entitlements` (jsonb, Zod-typed) holds limits; `Subscription.overrides` allows per-org overrides by platform admins. Code checks `getEntitlements(orgId)`, never `plan === 'pro'`.

## 4. Prisma schema (draft)

> This is a design draft to be refined into `packages/db/prisma/schema.prisma` in Phase 02. Some P1/P2 models are included now so migrations don't require disruptive restructuring later; they can be deferred from the first migration.

> **Implemented in Phase 06 as `GitHubConnection`** (table `github_connections`), with `installationId` in place of `provider` + `externalId`, an encrypted installation-token cache, and `Repository.connectionId` (nullable, `SET NULL`) in place of `installationId`. See `packages/db/prisma/schema.prisma` and [P06_PROJECT_MANAGEMENT.md](P06_PROJECT_MANAGEMENT.md) §2. The design below is kept as the original plan.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

// ───────────────────────────── Identity (Auth.js-compatible) ─────────────────────────────

model User {
  id               String    @id @default(cuid(2))
  email            String    @unique
  emailVerified    DateTime? @db.Timestamptz(3)
  name             String?
  image            String?
  timezone         String    @default("UTC")
  platformRole     PlatformRole @default(USER)   // staff/admin is separate from org roles
  deletedAt        DateTime? @db.Timestamptz(3)
  createdAt        DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt        DateTime  @updatedAt @db.Timestamptz(3)

  accounts         Account[]
  sessions         Session[]
  memberships      Membership[]
  teamMemberships  TeamMembership[]
  notifications    Notification[]
  notificationPrefs NotificationPreference[]
  @@map("users")
}

enum PlatformRole { USER SUPPORT ADMIN }

model Account {                       // OAuth links (GitHub sign-in etc.)
  id                String  @id @default(cuid(2))
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String? // encrypted at rest (see SECURITY_PLAN §6)
  access_token      String? // encrypted at rest
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String?
  session_state     String?
  user              User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([provider, providerAccountId])
  @@index([userId])
  @@map("accounts")
}

model Session {
  id           String   @id @default(cuid(2))
  sessionToken String   @unique
  userId       String
  expires      DateTime @db.Timestamptz(3)
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
  @@map("sessions")
}

// ───────────────────────────── Tenancy ─────────────────────────────

model Organization {
  id          String   @id @default(cuid(2))
  kind        OrganizationKind
  name        String
  slug        String   @unique            // used in UI URLs; API uses id
  avatarUrl   String?
  settings    Json     @default("{}")     // Zod: OrganizationSettings (e.g. storeSnippets)
  deletedAt   DateTime? @db.Timestamptz(3)
  createdAt   DateTime @default(now()) @db.Timestamptz(3)
  updatedAt   DateTime @updatedAt @db.Timestamptz(3)

  memberships     Membership[]
  invitations     Invitation[]
  teams           Team[]
  projects        Project[]
  installations   GitInstallation[]
  apiKeys         ApiKey[]
  subscription    Subscription?
  usageCounters   UsageCounter[]
  auditLogs       AuditLog[]
  @@map("organizations")
}

enum OrganizationKind { PERSONAL TEAM }

model Membership {
  id             String   @id @default(cuid(2))
  organizationId String
  userId         String
  role           OrgRole
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  updatedAt      DateTime @updatedAt @db.Timestamptz(3)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user           User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([organizationId, userId])
  @@index([userId])
  @@map("memberships")
}

enum OrgRole { OWNER ADMIN MEMBER VIEWER }

model Invitation {
  id             String   @id @default(cuid(2))
  organizationId String
  email          String
  role           OrgRole
  tokenHash      String   @unique
  invitedById    String
  expiresAt      DateTime @db.Timestamptz(3)
  acceptedAt     DateTime? @db.Timestamptz(3)
  revokedAt      DateTime? @db.Timestamptz(3)
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@index([organizationId, email])
  @@map("invitations")
}

model Team {                                   // P2
  id             String   @id @default(cuid(2))
  organizationId String
  name           String
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  organization   Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  members        TeamMembership[]
  projectAccess  ProjectTeamAccess[]
  @@unique([organizationId, name])
  @@map("teams")
}

model TeamMembership {                         // P2
  teamId String
  userId String
  team   Team @relation(fields: [teamId], references: [id], onDelete: Cascade)
  user   User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([teamId, userId])
  @@map("team_memberships")
}

// ───────────────────────────── Integrations ─────────────────────────────

model GitInstallation {
  id                String   @id @default(cuid(2))
  organizationId    String
  provider          GitProvider
  externalId        String              // GitHub installation id
  accountLogin      String              // GitHub org/user login
  accountType       String              // "Organization" | "User"
  suspendedAt       DateTime? @db.Timestamptz(3)
  createdById       String
  createdAt         DateTime @default(now()) @db.Timestamptz(3)
  updatedAt         DateTime @updatedAt @db.Timestamptz(3)
  organization      Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  repositories      Repository[]
  @@unique([provider, externalId])       // one install maps to exactly one org
  @@index([organizationId])
  @@map("git_installations")
}

enum GitProvider { GITHUB GITLAB BITBUCKET }

model Repository {
  id              String   @id @default(cuid(2))
  organizationId  String
  installationId  String
  externalId      String               // provider repo id (stable across renames)
  fullName        String               // owner/name (display; may change)
  defaultBranch   String
  isPrivate       Boolean
  sizeKb          Int?
  accessRevokedAt DateTime? @db.Timestamptz(3)
  createdAt       DateTime @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime @updatedAt @db.Timestamptz(3)
  installation    GitInstallation @relation(fields: [installationId], references: [id], onDelete: Cascade)
  projects        Project[]
  @@unique([installationId, externalId])
  @@index([organizationId])
  @@map("repositories")
}

// ───────────────────────────── Projects ─────────────────────────────

model Project {
  id               String   @id @default(cuid(2))
  organizationId   String
  name             String
  slug             String
  sourceType       ProjectSourceType
  repositoryId     String?
  trackedBranch    String?
  rootPath         String   @default("")     // monorepo subdirectory (P1)
  autoAnalyzeOnPush Boolean @default(true)
  schedule         String?                   // cron expression (P1)
  latestRunId      String?  @unique          // denormalized pointer for fast dashboards
  archivedAt       DateTime? @db.Timestamptz(3)
  createdById      String
  createdAt        DateTime @default(now()) @db.Timestamptz(3)
  updatedAt        DateTime @updatedAt @db.Timestamptz(3)

  organization     Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  repository       Repository?  @relation(fields: [repositoryId], references: [id], onDelete: SetNull)
  configs          AnalysisConfig[]
  runs             AnalysisRun[]
  issues           Issue[]
  uploads          SourceUpload[]
  reports          Report[]
  teamAccess       ProjectTeamAccess[]
  @@unique([organizationId, slug])
  @@index([organizationId, archivedAt])
  @@index([repositoryId])
  @@map("projects")
}

enum ProjectSourceType { GIT_PROVIDER UPLOAD }

model ProjectTeamAccess {                      // P2: restrict project to teams
  projectId String
  teamId    String
  project   Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  team      Team    @relation(fields: [teamId], references: [id], onDelete: Cascade)
  @@id([projectId, teamId])
  @@map("project_team_access")
}

model SourceUpload {
  id             String   @id @default(cuid(2))
  organizationId String
  projectId      String
  storageKey     String   @unique
  fileName       String
  sizeBytes      BigInt
  sha256         String?
  status         UploadStatus @default(PENDING)
  expiresAt      DateTime @db.Timestamptz(3)
  createdById    String
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  project        Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  @@index([organizationId, projectId])
  @@map("source_uploads")
}

enum UploadStatus { PENDING UPLOADED CONSUMED EXPIRED }

model AnalysisConfig {            // versioned: each change creates a new row; runs reference the version used
  id             String   @id @default(cuid(2))
  organizationId String
  projectId      String
  version        Int
  config         Json                // Zod: ProjectAnalysisConfig (exclusions, thresholds, rule toggles, severity overrides)
  configHash     String              // sha256 of canonical JSON — part of cache keys & idempotency
  createdById    String
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  project        Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  runs           AnalysisRun[]
  @@unique([projectId, version])
  @@map("analysis_configs")
}

// ───────────────────────────── Analysis ─────────────────────────────

model AnalysisRun {
  id               String   @id @default(cuid(2))
  organizationId   String
  projectId        String
  configId         String
  number           Int                       // per-project sequence for display (#42)
  trigger          RunTrigger
  triggeredById    String?
  status           RunStatus @default(QUEUED)
  commitSha        String?
  branch           String?
  uploadId         String?
  baseRunId        String?                   // previous completed run used for incremental + diff
  engineVersion    String                    // analysis-core version
  scoringVersion   String
  resultSchemaVersion Int
  summary          Json?                     // Zod: RunSummary (aggregates for dashboards & trends)
  debtMinutes      Int?                      // denormalized from summary for sorting/filtering
  healthScore      Int?                      // 0–100
  rating           DebtRating?
  linesOfCode      Int?
  filesAnalyzed    Int?
  errorCode        String?
  errorMessage     String?                   // user-safe message
  correlationId    String
  cancelRequestedAt DateTime? @db.Timestamptz(3)
  heartbeatAt      DateTime? @db.Timestamptz(3)
  queuedAt         DateTime @default(now()) @db.Timestamptz(3)
  startedAt        DateTime? @db.Timestamptz(3)
  finishedAt       DateTime? @db.Timestamptz(3)

  project          Project        @relation(fields: [projectId], references: [id], onDelete: Cascade)
  config           AnalysisConfig @relation(fields: [configId], references: [id])
  fileMetrics      FileMetric[]
  dependencies     DependencySnapshot[]
  diagnostics      RunDiagnostic[]
  @@unique([projectId, number])
  @@index([organizationId, projectId, queuedAt(sort: Desc)])
  @@index([status, heartbeatAt])             // stale-run reaper
  @@map("analysis_runs")
}

enum RunTrigger { MANUAL PUSH SCHEDULE UPLOAD API }
enum RunStatus  { QUEUED FETCHING ANALYZING INGESTING COMPLETED FAILED CANCELLED TIMED_OUT }
enum DebtRating { A B C D E }

model FileMetric {
  id               String  @id @default(cuid(2))
  organizationId   String
  runId            String
  path             String
  language         String
  linesOfCode      Int
  linesTotal       Int
  functions        Int
  maxCyclomatic    Int?
  avgCyclomatic    Float?
  maxCognitive     Int?
  maxNesting       Int?
  duplicatedLines  Int     @default(0)
  issueCount       Int
  debtMinutes      Int
  run              AnalysisRun @relation(fields: [runId], references: [id], onDelete: Cascade)
  @@unique([runId, path])
  @@index([organizationId, runId, debtMinutes(sort: Desc)])  // hotspots
  @@map("file_metrics")
}

model RunDiagnostic {                 // skipped files, parse errors, limits hit — transparency, not issues
  id             String @id @default(cuid(2))
  organizationId String
  runId          String
  kind           DiagnosticKind
  path           String?
  message        String
  run            AnalysisRun @relation(fields: [runId], references: [id], onDelete: Cascade)
  @@index([runId, kind])
  @@map("run_diagnostics")
}

enum DiagnosticKind { PARSE_ERROR FILE_TOO_LARGE UNSUPPORTED_LANGUAGE BINARY_FILE TIMEOUT EXCLUDED_GENERATED CONFIG_WARNING }

model DependencySnapshot {
  id              String  @id @default(cuid(2))
  organizationId  String
  runId           String
  ecosystem       String             // npm, pypi, maven, packagist, go
  manifestPath    String
  name            String
  versionSpec     String             // as declared
  resolvedVersion String?            // from lockfile
  isDirect        Boolean
  isDev           Boolean
  latestVersion   String?
  deprecated      Boolean @default(false)
  advisories      Json    @default("[]")   // Zod: AdvisoryRef[] (OSV ids, severity)
  run             AnalysisRun @relation(fields: [runId], references: [id], onDelete: Cascade)
  @@index([runId])
  @@index([organizationId, ecosystem, name])
  @@map("dependency_snapshots")
}

// ───────────────────────────── Issues ─────────────────────────────

model Issue {
  id                 String   @id @default(cuid(2))
  organizationId     String
  projectId          String
  fingerprint        String
  ruleId             String             // e.g. "complexity/cyclomatic"
  ruleVersion        Int
  category           IssueCategory
  severity           Severity
  confidence         Confidence
  language           String?
  title              String
  description        String
  suggestion         String
  effortMinutes      Int
  filePath           String
  startLine          Int
  endLine            Int
  startColumn        Int?
  symbol             String?
  metricValue        Float?             // e.g. complexity 27
  metricThreshold    Float?             // e.g. threshold 15
  relatedLocations   Json?              // duplicates: other clone locations
  snippet            String?            // short excerpt; only if org setting allows (SECURITY_PLAN §7)
  status             IssueStatus @default(OPEN)
  statusReason       String?
  statusChangedById  String?
  firstDetectedAt    DateTime @db.Timestamptz(3)
  firstDetectedRunId String
  lastDetectedAt     DateTime @db.Timestamptz(3)
  lastDetectedRunId  String
  resolvedAt         DateTime? @db.Timestamptz(3)
  createdAt          DateTime @default(now()) @db.Timestamptz(3)
  updatedAt          DateTime @updatedAt @db.Timestamptz(3)

  project            Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  events             IssueEvent[]
  @@unique([projectId, fingerprint])
  @@index([organizationId, projectId, status, severity])
  @@index([projectId, category, status])
  @@index([projectId, filePath])
  @@index([projectId, ruleId])
  @@map("issues")
}

enum IssueCategory {
  COMPLEXITY DUPLICATION DEAD_CODE LONG_FUNCTION LARGE_FILE EXCESSIVE_PARAMETERS
  DEEP_NESTING NAMING MAINTAINABILITY DEPENDENCY_RISK DEPRECATED_PACKAGE CODE_SMELL
}
enum Severity    { INFO LOW MEDIUM HIGH CRITICAL }
enum Confidence  { LOW MEDIUM HIGH }
enum IssueStatus { OPEN RESOLVED REOPENED ACKNOWLEDGED WONT_FIX FALSE_POSITIVE }

model IssueEvent {
  id             String   @id @default(cuid(2))
  organizationId String
  issueId        String
  runId          String?
  type           IssueEventType
  fromValue      String?
  toValue        String?
  actorUserId    String?            // null when system-generated
  note           String?
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  issue          Issue @relation(fields: [issueId], references: [id], onDelete: Cascade)
  @@index([issueId, createdAt])
  @@index([organizationId, runId])
  @@map("issue_events")
}

enum IssueEventType { DETECTED RESOLVED REOPENED STATUS_CHANGED SEVERITY_CHANGED }

model RuleDefinition {        // global catalog, upserted from code at deploy (source of truth = analyzer packages)
  id               String   @id           // "complexity/cyclomatic"
  version          Int
  category         IssueCategory
  defaultSeverity  Severity
  confidence       Confidence
  title            String
  description      String                 // markdown docs shown in UI
  languages        String[]
  deprecatedAt     DateTime? @db.Timestamptz(3)
  updatedAt        DateTime @updatedAt @db.Timestamptz(3)
  @@map("rule_definitions")
}

// ───────────────────────────── Reports & notifications ─────────────────────────────

model Report {
  id             String   @id @default(cuid(2))
  organizationId String
  projectId      String
  runId          String
  format         ReportFormat
  status         ReportStatus @default(PENDING)
  storageKey     String?
  requestedById  String
  expiresAt      DateTime? @db.Timestamptz(3)
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  project        Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  @@index([organizationId, projectId, createdAt(sort: Desc)])
  @@map("reports")
}

enum ReportFormat { CSV JSON PDF }
enum ReportStatus { PENDING READY FAILED EXPIRED }

model Notification {
  id             String   @id @default(cuid(2))
  userId         String
  organizationId String
  type           String               // "analysis.completed", "rating.changed", ...
  payload        Json                 // Zod-typed per type
  readAt         DateTime? @db.Timestamptz(3)
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  user           User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId, readAt, createdAt(sort: Desc)])
  @@map("notifications")
}

model NotificationPreference {
  userId         String
  organizationId String
  type           String
  inApp          Boolean @default(true)
  email          Boolean @default(true)
  user           User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([userId, organizationId, type])
  @@map("notification_preferences")
}

// ───────────────────────────── Billing ─────────────────────────────

model Plan {
  id            String  @id                 // "free", "pro", "team", "agency"
  name          String
  stripePriceIds String[]
  entitlements  Json                        // Zod: Entitlements
  isPublic      Boolean @default(true)
  subscriptions Subscription[]
  @@map("plans")
}

model Subscription {
  id                   String   @id @default(cuid(2))
  organizationId       String   @unique
  planId               String
  status               SubscriptionStatus
  stripeCustomerId     String?  @unique
  stripeSubscriptionId String?  @unique
  currentPeriodStart   DateTime? @db.Timestamptz(3)
  currentPeriodEnd     DateTime? @db.Timestamptz(3)
  cancelAtPeriodEnd    Boolean  @default(false)
  trialEndsAt          DateTime? @db.Timestamptz(3)
  overrides            Json?                 // platform-admin entitlement overrides
  updatedAt            DateTime @updatedAt @db.Timestamptz(3)
  organization         Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  plan                 Plan @relation(fields: [planId], references: [id])
  @@map("subscriptions")
}

enum SubscriptionStatus { TRIALING ACTIVE PAST_DUE CANCELED INCOMPLETE }

model UsageCounter {
  organizationId String
  metric         String          // "analysis_runs", "loc_analyzed"
  periodStart    DateTime @db.Timestamptz(3)
  value          BigInt   @default(0)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@id([organizationId, metric, periodStart])
  @@map("usage_counters")
}

// ───────────────────────────── Platform ─────────────────────────────

model ApiKey {
  id             String   @id @default(cuid(2))
  organizationId String
  name           String
  prefix         String              // "cdr_live_ab12" shown in UI
  keyHash        String   @unique    // sha256(secret)
  scopes         String[]            // "projects:read", "analyses:write", ...
  lastUsedAt     DateTime? @db.Timestamptz(3)
  expiresAt      DateTime? @db.Timestamptz(3)
  revokedAt      DateTime? @db.Timestamptz(3)
  createdById    String
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@index([organizationId])
  @@map("api_keys")
}

model AuditLog {
  id             String   @id @default(cuid(2))
  organizationId String?           // null for platform-level events
  actorUserId    String?
  actorType      String            // "user" | "api_key" | "system" | "platform_admin"
  action         String            // "member.role_changed", "project.deleted", ...
  targetType     String?
  targetId       String?
  metadata       Json?
  ipHash         String?
  requestId      String?
  createdAt      DateTime @default(now()) @db.Timestamptz(3)
  organization   Organization? @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  @@index([organizationId, createdAt(sort: Desc)])
  @@map("audit_logs")
}

model WebhookDelivery {            // inbound idempotency (GitHub X-GitHub-Delivery, Stripe event id)
  id          String   @id         // provider delivery id
  provider    String
  eventType   String
  receivedAt  DateTime @default(now()) @db.Timestamptz(3)
  processedAt DateTime? @db.Timestamptz(3)
  @@index([provider, receivedAt])
  @@map("webhook_deliveries")
}
```

## 5. Zod-typed JSON columns

Defined in `packages/shared/src/schemas/` and used for every read/write:

| Column | Schema | Shape (abridged) |
|---|---|---|
| `Organization.settings` | `OrganizationSettingsSchema` | `{ storeSnippets: boolean, defaultBranchPolicy, ... }` |
| `AnalysisConfig.config` | `ProjectAnalysisConfigSchema` | `{ exclude: string[], include?: string[], thresholds: {...}, rules: Record<ruleId, {enabled, severity?}>, scoring: { includeLowConfidence } }` |
| `AnalysisRun.summary` | `RunSummarySchema` | `{ loc, files, languages: {lang: {files, loc, support}}, issues: {byCategory, bySeverity, new, resolved, reopened}, debtMinutes, debtRatio, rating, healthScore, unsupportedFiles, diagnosticsCount }` |
| `DependencySnapshot.advisories` | `AdvisoryRefSchema[]` | `{ id: 'GHSA-…', severity, summary, fixedIn? }` |
| `Plan.entitlements` | `EntitlementsSchema` | `{ maxProjects, maxMembers, maxLocPerProject, analysesPerMonth, retentionDays, maxConcurrentRuns, exports: [...], features: [...] }` |
| `Notification.payload` | discriminated union by `type` | |

## 6. Index and query notes

- Issue explorer default query: `WHERE organizationId = $1 AND projectId = $2 AND status IN ('OPEN','REOPENED','ACKNOWLEDGED') ORDER BY severity DESC, effortMinutes DESC` → served by `(organizationId, projectId, status, severity)`.
- Free-text search over issue titles/paths (P1): `pg_trgm` GIN index on `filePath` and `title`.
- Trend chart: last N completed runs for a project from `analysis_runs` only (summary columns), never aggregating `issues`.
- Ingest performs **set-based upserts** (`INSERT … ON CONFLICT (project_id, fingerprint) DO UPDATE`) in batches of ~1,000 via `$executeRaw` with typed parameters, plus a single `UPDATE … SET status='RESOLVED' WHERE last_detected_run_id <> $run AND status IN ('OPEN','REOPENED')`. Prisma's per-row API would be too slow for 50k-issue runs.

## 7. Row-level security (planned hardening)

When enabled (decision D3), each tenant table gets:

```sql
ALTER TABLE issues ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON issues
  USING (organization_id = current_setting('app.organization_id', true));
```
The tenant Prisma extension runs `SELECT set_config('app.organization_id', $1, true)` inside each tenant transaction. Workers and migrations use a role with `BYPASSRLS` only where required (ingest uses tenant-scoped role per run).

## 8. Migrations policy

- Prisma Migrate; migrations committed and reviewed; `prisma migrate deploy` in CI/CD before app rollout.
- Expand → migrate → contract for breaking changes (no destructive change in the same release that stops using a column).
- CI checks: migration drift (`prisma migrate diff`), and that the schema compiles.
- Seed script (`packages/db/prisma/seed.ts`) creates plans and **development-only** fixtures; refuses to run when `NODE_ENV=production`.

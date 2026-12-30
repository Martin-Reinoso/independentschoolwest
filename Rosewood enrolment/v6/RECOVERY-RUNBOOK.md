# V6 Recovery Runbook

> [2028 intake release and recovery guidance](NEW-INTAKE-2028.md) · New EOIs 2026.39 and Applications 2026.40. Earlier entries below describe prior releases. Existing offers remain separate.

## Offer signing arrangements — 8 November 2026

The main carer can receive/sign an offer while another required guardian has a contact
restriction. Default completion still requires all listed guardians; staff can record
an approved main-carer-only arrangement per child before issue. Restricted guardians
are not contacted and source Applications remain unchanged. EOI 2026.32 / Application
2026.33 pin this interface; agreement 2026.5 remains approved. See
[behaviour, compatibility and validation](post-offer/SIGNING-ARRANGEMENTS-2026-11-08.md).


## Current acceptance workflow

Families accept the provisional offer and terms now; financial choices come later.
Staff do not enter acceptance or registration-condition deadlines, fee schedules,
bond selections/credits, or payment/refund periods. New offers have no automatic
acceptance expiry; registration and written commencement confirmation remain conditions.
Agreement 2026.5 is active; current assets are EOI 2026.31 / Application 2026.32.
See [current release and verification](post-offer/NO-OFFER-DEADLINES-2026-11-08.md).
Older financial/deadline requirements below are historical and superseded.


## Current offer activation — 8 November 2026

The user approved the final terms and real offers are enabled. The exact contract hash,
no-email activation and passing regression/live checks are recorded in
[activation evidence](post-offer/OFFER-ACTIVATION-2026-11-08.md). Historical candidate
and pending-approval statements below do not describe the current release.


## Conditional offers candidate recovery

Not deployed. A resend rotates one recipient’s family task with an available unsigned child offer and invalidates the previous link/challenges/sessions through task revalidation. Never rewrite an accepted packet or original Application. Unsigned withdrawal preserves evidence; signed agreements need a separate reviewed process. Clear only the approved-contract hash to stop new issuance while retaining access; disabling the entire feature also stops family access. Restore family records, letter artifacts, offer associations, tasks, immutable packets/signatures, audit and outbox together into isolated tables. See [implementation notes](POST-OFFER-IMPLEMENTATION-2026-11-08.md).


## Guardian reports a missing signing OTP

1. Identify the specific child's Application and current signer task using restricted,
   projection-limited metadata. Siblings have separate signature-request links.
2. Distinguish invitation delivery, an actual OTP challenge/send, and a generic code
   request response. A generic success response alone is not evidence of an email.
3. Compare task status/expiry, current task hash, matching invited email, contact
   permission, signature evidence and per-task/email rate counters. Do not print tokens,
   code HMACs, full addresses or family answers in ordinary output or Git.
4. For a completed task, direct the guardian to the other child's separate email. If
   messages are grouped, expand them individually. From Application 2026.29, a current
   completed task plus matching email shows **Signature already recorded** and does not
   consume the shared email OTP allowance; link/cooldown throttles still apply.
5. For an actual send, correlate its SES handoff and delivery feedback. Mail-server
   delivery does not prove inbox placement. Preserve limits and contact restrictions;
   do not create a duplicate application, bypass OTP or reopen a completed signature.
6. Do not send a replacement invitation or OTP during a read-only investigation.
   A resend is a separate, expressly authorised family communication.

## Reviewed family communications

- The main DynamoDB table is authoritative for the `FAMILY_COMM` master, recipient
  copies, invitation index, application links and outbox state. The audit table is
  authoritative for attributable review/send history. Google Sheets are not a backup
  and contain no family-communication projection.
- Restore the master, every `RECIPIENT` copy, `INVITE_ID` index, every `APP` link,
  related outbox receipt/failure and audit events from the same recovery point. Do not
  restore or edit only one child link.
- `reviewed` means no email was queued. Staff should reopen the workspace and recheck
  every current application and recipient before deciding whether to send.
- `sent` plus an outbox pending/receipt/failure record is send evidence. Do not create a
  duplicate communication merely because delivery is delayed; inspect the linked
  private copy and durable outbox state first.
- Reviewed HTML/plain-text snapshots are evidence and must remain unchanged. Prepare a
  new reviewed message rather than altering a saved or sent copy.
- If a master is `sent` but its transactional child links or outbox set are incomplete,
  stop manual sends and investigate a restore/integrity incident. The normal transaction
  must produce the complete graph or no graph.
- Use only synthetic records during recovery verification. Never print recipient
  addresses or message bodies in ordinary logs or incident notes.

## Cohort-planning records

- `prospect_family`, `prospect_child` and `prospect_application_link` live in the
  authoritative main DynamoDB table; prospect audit events live in the restricted audit
  table. Existing PITR and locked AWS Backup recovery points cover them.
- There is intentionally no Google Sheets projection to rebuild. Do not restore from an
  informal planning spreadsheet or treat spreadsheet colours/totals as authoritative.
- Restore main and audit tables to new isolated recovery resources, validate aggregate
  prospect-family/child/link counts and one synthetic relationship, then follow the
  normal authorised cutover process. Never print notes, names, email or phone values.
- A missing uniqueness claim can make a forecast unsafe. Stop manual linking and
  reconcile the child link and `PROSPECT_APP_LINK#{applicationId}` together before
  resuming writes. Do not edit an Application to repair a planning link.
- Archiving is non-destructive. Do not delete the family/children to remove them from a
  forecast; use the audited archive operation.

## One-off case correspondence and meetings

- Application Review is not a recovery surface for emails or bookings. Use the separate **Family communications** and **Principal meetings** workspaces.
- A failed email remains in the durable outbox and follows the existing bounded retry and terminal-failure alarms. Do not create a duplicate application to retry correspondence.
- A draft case email can be edited only while its status remains `draft`. Sending changes it to `sent` and creates the outbox item atomically.
- SES feedback updates only the linked case-message delivery projection; it cannot alter the application.
- A meeting invitation is unique per application, schedule and recipient email while active. If staff see the duplicate-invitation conflict, inspect the existing invitation/booking rather than sending another link.
- If a meeting invitation expires before booking, create a new invitation for the same application and schedule. Do not expose or reuse the old token.
- If a booking reports that the time is unavailable, refresh available slots. Never overwrite a booked slot.
- If a family reports that a slot was lost during a change, inspect the booking, old slot, new slot, both meeting-invitation indexes and `meeting.booking_changed` audit together. The transaction should retain either the original booking or the complete replacement, never a partial state.
- Do not manually mark a slot available without reconciling its `bookingId`, and do not delete an application or invitation to free a slot.
- A booked family can reopen the original private invitation and reverify the invited email until the meeting time. There is no family cancellation endpoint; exceptional cancellation remains staff-governed pending a separately approved workflow.
- Case and meeting entities are covered by the retained table's existing point-in-time recovery boundary.

## Safety Rules

- Use only `ap-southeast-2` and verify the AWS account before any restore.
- Keep stack termination protection enabled during normal operation. Disabling it
  requires explicit change approval and is not needed for ordinary stack updates.
- Never restore over production. Restore to a new table, validate it, then change
  configuration through a reviewed deployment.
- Do not print or export family values while diagnosing recovery.
- Record who authorised the recovery, restore point, resources and validation outcome.

## Daily Checks

1. Confirm the Lambda error/throttle alarms, email-delivery and outbox permanent-failure
   alarms, and all five production-canary alarms are `OK`.
2. Confirm the latest scheduled backup jobs for both DynamoDB tables completed.
3. Investigate any backup or application-error notification before normal processing.
4. Confirm the restricted enrolment Drive has no public or link-wide sharing.

## Automated Production Canary

EventBridge invokes the existing V6 Lambda every 10 minutes with a dedicated canary
event. The invocation performs non-writing checks and publishes these CloudWatch metrics
in `Rosewood/Enrolment`:

- `PublicFormAvailability`: family/EOI, guardian-signing and staff HTML/JavaScript/CSS
  assets are reachable and contain their expected release markers
- `BackendHealthAvailability`: `/v6/health` is reachable, reports `ok` and matches the
  immutable EOI and Application versions bundled with the Lambda
- `EoiAddressAvailability`: `/v6/eoi/config` accepts only the production origin, retains
  `no-store` and returns an enabled Australian Google Places browser configuration
- `ApplicationWorkflowAvailability`: Application context/status and staff dashboard
  routes are reachable and still reject an unauthenticated request with
  `SESSION_REQUIRED`
- `OperationalPipelineAvailability`: a projection-limited DynamoDB query confirms that
  email, Sheets or Slack work has not remained pending for more than 15 minutes; the
  query does not load queued payloads

Each availability alarm requires two consecutive failed or missing 10-minute observations before
alerting the encrypted SNS topic. It sends a second state-change notification after
recovery. The topic emails `info@ffe.org.au` and `frjativa@gmail.com`; each new email
subscription must be confirmed once from its AWS confirmation message.

When an alarm arrives:

1. Identify the named alarm; do not request or create a family record for diagnosis.
2. Review the latest `production_canary` CloudWatch log entry. It contains only check
   names, duration, availability and a bounded safe failure reason.
3. For a public-form alarm, confirm GitHub Pages deployment and asset availability.
4. For backend health, check Lambda status, the normal error alarm and `/v6/health`.
5. For EOI address configuration, follow **Recover Google Address Suggestions** below;
   manual address entry should remain available while Google is unavailable.
6. For protected-workflow failure, confirm the route still returns `401` and
   `SESSION_REQUIRED` without using a real invitation or session.
7. For a stale-pipeline alarm, inspect only pending age, event type and attempt count;
   then follow the provider-specific SES, Sheets or Slack recovery section.
8. For throttling, review concurrency and request volume before changing limits. For an
   email-delivery alarm, inspect the restricted SES event and application status rather
   than searching ordinary logs by recipient address.
9. Confirm a later successful scheduled observation returns the alarm to `OK`. Do not
   force an alarm state to hide an unresolved production issue.

## Restore Authoritative Records

1. Choose a DynamoDB point-in-time or AWS Backup recovery point.
2. Restore to synthetic names such as `rosewood-recovery-main-YYYYMMDD-HHMM` and
   `rosewood-recovery-audit-YYYYMMDD-HHMM`.
3. Keep restored tables disconnected from production Lambda.
4. Compare aggregate counts, schema keys and synthetic canary IDs only.
5. If valid, prepare a reviewed configuration change for a verification Lambda.
6. Obtain explicit approval before changing production configuration.
7. Keep old production tables deletion-protected until the incident closes.

## Rebuild Google Reporting Projections

The rebuild command is a dry run unless an explicit confirmation is supplied:

```text
pnpm rebuild-projections
pnpm rebuild-projections -- --apply --confirm=REBUILD_GOOGLE_PROJECTIONS
```

Before applying, validate AWS record counts, all three spreadsheet IDs and the
delegated Google identity. Applying clears projection data rows while preserving and
repairing canonical headers. Record only counts, not family values.

## Recover Google Drive Documents

- Use the exact Drive file ID stored in DynamoDB; filenames are not authoritative.
- Confirm the file remains inside the approved enrolment folder before using it.
- Do not create a public or link-wide sharing URL during recovery.
- Use Google account recovery/version features according to the organisation's Drive
  administration and retention settings.
- If a file cannot be safely recovered, record the incident and request a replacement
  from the family rather than copying from an unknown source.

### Diagnose staff document preview

1. Confirm the staff session is current and the application detail still lists the
   document. Do not copy a Drive ID or presigned URL into a ticket or log.
2. A five-minute preview expiry is expected. Close and reopen Preview once before
   treating it as an incident.
3. `DOCUMENT_NOT_FOUND` means the requested identifier is not attached to that
   application. `DOCUMENT_MISMATCH` means Drive folder, application/category metadata,
   MIME/size or file signature validation failed. Do not bypass either result by
   creating a public Drive link.
4. Confirm the Lambda role retains only `GetObject`, `PutObject` and `DeleteObject` for
   `pending/*`, the staging bucket remains private and KMS-encrypted, and its one-day
   lifecycle is enabled. Do not make the bucket public or convert it to permanent
   document storage.
5. Use the restricted `staff.document_previewed` audit event to confirm authorised
   access without recording URL tokens or storage identifiers in incident notes.

## Recover A Missing Signature Request

1. Confirm the application is submitted and the signer is still pending.
2. Confirm the authoritative signer control says contact is permitted. Stop if it says
   **Do not contact**; neither staff nor the repair command may bypass that value.
3. Confirm no current invited task exists before using the dry-run repair command.
4. Prefer the applicant's read-only **Resend signature request** action for an ordinary
   delivery problem. It rotates the task and is rate-limited and idempotent.
5. If the email is wrong, the submitting applicant should use **Correct email address**
   and step-up OTP. Do not edit DynamoDB or Sheets manually.
6. If operational repair is necessary, run `pnpm repair-signature-invitations` without
   apply first. Review aggregate output only, then use the documented explicit apply
   confirmation. Re-run dry mode to confirm zero missing permitted tasks.

An email correction keeps the application ID, submitted revision and primary signature.
It must leave the old task `revoked`, expire matching OTP challenges and signing
sessions, preserve the previous email in restricted history and record audit events for
correction and revocation. If correction and signing race, exactly one conditional
transaction succeeds; refresh the authoritative application before any further action.

If the replacement email was accepted by SES but the family reports non-delivery, check
the outbox receipt and SES feedback. `accepted_by_ses` is not proof that the recipient's
mailbox accepted or displayed the message. Never expose a full historical email in an
ordinary log or family-facing response.

## Recover Expired Or Missing Application Invitation Access

This recovery is for an application that is still `invited` or `in_progress` but no
longer has usable invitation access. It is not guardian-signature recovery.

1. Find the existing application in the staff portal. Do not create a new invitation.
2. If the row offers **Resend**, its invitation is active; use the ordinary resend path
   only when a replacement active link is required.
3. If the row offers **Renew access**, confirm the recipient and select it once.
4. Confirm the result says saved progress was preserved, refresh the row and require
   it to offer **Resend** with a new 14-day expiry.
5. If renewal reports that access is already active or that the application changed,
   refresh the portal before taking any further action. Do not retry using a different
   operation or create a duplicate application.

Renewal is an authorised, rate-limited and audited staff operation. Its DynamoDB
transaction requires the same application ID, invitation ID, editable status and
revision observed by the portal. It replaces or recreates only invitation access,
queues one private email, preserves the original application and family child IDs, and
is idempotent for duplicate confirmation requests. Submitted applications are never
eligible. A retained expired token is removed when its index still exists; any already
expired token is also rejected by the access endpoint's expiry check.

## Recover A Public Application-Link Request

1. Check the staff portal **Link requests**, related invitation/Application and Email
   Events. Do not ask the family for child data and do not inspect ordinary logs for a
   full email address.
2. If the family submits the public card again, the service normally rotates the link
   on the same family invitation/Application. It must not create a duplicate.
3. If the old invitation index has expired, the backend uses the durable hashed-email
   request index and retained Application to recreate only the same invitation access.
4. If the portal shows a queued email, follow the outbox/SES recovery below rather than
   submitting repeated synthetic requests.
5. If the email/application relationship conflicts, stop automated recovery and review
   the restricted audit history. Never repair the conflict by linking an EOI based on
   email or manually editing a Sheet.

The public success response is deliberately generic and is not delivery evidence.

The staff **Application-link requests** list separates request state from delivery
evidence. **Email sent** means SES accepted the message, while **Email delivered** means
the destination mail server accepted it and may still place it in junk. **Delivery
status unavailable** is expected for some older requests after temporary receipts or
feedback expire; it is not evidence that the email is queued or failed. Investigate the
Application's current invitation access and retained events before using an authorised
resend or renewal. Never create a duplicate Application to compensate.
Authoritative success requires the request transaction plus outbox/SES status.

## Recover A Community Enquiry Notification

1. Treat the `COMMUNITY_ENQUIRY#enquiry-id` DynamoDB item as authoritative. The email
   received by `info@ffe.org.au` is a notification, not the only copy of the enquiry.
2. Find the record by its `ENQ-...` reference using an authorised, projection-limited
   DynamoDB operation. Do not print all enquiries, email addresses or messages into
   logs, terminal transcripts or tickets.
3. Check the related email outbox receipt and SES delivery status using the enquiry ID
   or reference. If work remains pending, allow the one-minute outbox worker to retry.
4. If the outbox reaches terminal failure, resolve the SES/configuration issue before
   an authorised idempotent replay. Never create a second enquiry record to compensate.
5. If the mailbox message was deleted after successful delivery, the encrypted record
   remains covered by point-in-time recovery and locked same-region backups. Restore to
   a separate recovery table for investigation rather than changing production.
6. Community enquiries have no Google Sheet projection and never create an EOI,
   invitation or Application during recovery.

## Recover SES Delivery Feedback Or Failed Outbox Work

1. For a signer-delivery issue, inspect the authorised application status and the
   corresponding `EMAIL_MESSAGE#messageId` index; do not search logs by full email.
2. Confirm the stack configuration set, encrypted SNS topic, Lambda subscription and
   permission are active in `ap-southeast-2`.
3. `accepted_by_ses`, `delivered`, `delayed`, `bounced`, `complained`, `rejected` and
   `rendering_failed` are distinct states. Do not manually mark delivery based only on
   an outbox receipt.
4. Duplicate SNS notifications are safe. If a signature event reached Lambda before
   its message index, Lambda intentionally fails that invocation so SNS retries after
   correlation is committed.
5. If `RosewoodOutboxPermanentFailureAlarm` fires, inspect the restricted
   `OUTBOX_FAILED` record by event ID and type. Do not copy its payload into a ticket.
   Resolve the provider/configuration cause before any authorised replay.
6. Never replay a completed event or create a new application to compensate. Preserve
   the original business record and use an idempotent recovery operation.

If an OTP or transactional send fails with authorization against a
`configuration-set/...` resource, confirm the Lambda role's `ses:SendEmail` statement
contains the exact managed configuration-set ARN as well as the verified sender
identities. Repair it through a reviewed CloudFormation change set; do not disable the
configuration set or broaden email permission to `*` as a workaround.

## Recover Or Diagnose A V6.11 Draft Upgrade

Editable older drafts upgrade only when the family verifies the invitation or selects
that child. The operation is conditional on the prior revision and form version.

1. Check for `application.form_definition_upgraded` in the restricted audit record and
   an immutable `form_definition_upgraded` application revision.
2. Confirm the current record is `rosewood-application-2026.13` and that aggregate answer
   key count did not decrease. Do not print family answers into logs or tickets.
   A retained `previous_school_attended`, `previous_school_name` or
   `previous_school_year_level` value is expected historical data and must not be
   deleted merely because V6.8 through V6.11 no longer render it.
3. If the conditional update lost a race, ask the family to refresh; do not manually
   change `formVersion`, revision or answers.
4. Never run this process against a submitted, pending-signature, staff-review or
   completed application. Those records must remain pinned to their submitted contract.
5. Google Sheets may lag until the outbox runs. Repair/rebuild the projection from
   DynamoDB rather than editing the Sheet.

## Recover Google Address Suggestions

Address suggestions are optional and must fail open to manual entry.

1. Confirm the family still sees the structured manual address fields. If not, treat it
   as a frontend release incident rather than a Google incident.
2. Check Maps JavaScript API and Places API (New) status/quota in project
   `notional-weft-504315-q9` (`Rosewood Enrolment Production`) without copying family
   searches into tickets or logs.
3. Confirm the browser key restrictions still allow only `https://ffe.org.au/*` and
   `https://www.ffe.org.au/*` and only the two approved APIs.
4. Confirm `GOOGLE_MAPS_BROWSER_API_KEY` exists in the existing AWS configuration secret
   without printing its value. Rotate it if exposure is suspected, update the secret,
   recycle Lambda and revoke the old key.
5. For EOI, confirm `GET /v6/eoi/config` returns an enabled Google Places configuration
   from an allowed production origin without copying or logging the key. For Application,
   use a synthetic invitation and OTP. The page must
   send origin-only referrer data and must never expose the private invitation URL.
6. Do not delay applications while Google is unavailable. Families can complete the
   same authoritative fields manually.

## Recover Slack Application Notifications

Slack is an operational prompt, not evidence that an application is complete. Confirm
completion in DynamoDB or the authorised staff portal before taking action.

1. Check the outbox receipt for the Slack event using the application reference only;
   do not copy application answers into logs or incident notes.
2. If no receipt exists, confirm the pending outbox item remains available for the
   one-minute EventBridge retry and review the Lambda error log for a bounded delivery
   status. Do not manually post family details to compensate.
3. Confirm the internal app **Rosewood Enrolment Notifications** is installed in the
   FamiliesForEducation workspace, with the pending webhook assigned to private
   `#enrolments-committee` and the completion webhook assigned to `#enrolments`.
4. Confirm `SLACK_PENDING_WEBHOOK_URL` and `SLACK_COMPLETION_WEBHOOK_URL` exist in the
   existing AWS configuration secret without printing their values. Recycle the Lambda
   after a secret-only update because configuration is cached by warm environments.
5. If either webhook is exposed or revoked, create a replacement for the same channel,
   update only the corresponding secret key, recycle the Lambda, then revoke the former
   webhook. Do not store a replacement in Git, a ticket, Slack or Google Sheets.
6. Do not replay an event when a successful outbox receipt already exists. If manual
   recovery is authorised for a genuinely undelivered event, preserve the same
   idempotency boundary and disclose only the names, reference, relevant time and the
   generic staff-portal link allowed for that event type.

## Recovery Drill

Run a synthetic DynamoDB restore drill at least annually and after material storage
changes. Restore to new resources, verify encryption and counts, test the projection
dry run, and clean up only after approval. Never use a real family record as a canary.


## Remove automatic Application invitation expiry (11 October 2026)

Deploy the compatible backend first. Create and verify AVAILABLE on-demand backups
of both the main and audit tables before applying the metadata migration. Run from
`backend` using credentials for the verified production account and Sydney region:

```text
node scripts/remove-invitation-expiry.mjs --table=MAIN_TABLE --audit-table=AUDIT_TABLE
node scripts/remove-invitation-expiry.mjs --table=MAIN_TABLE --audit-table=AUDIT_TABLE --apply --actor=OPERATOR --confirm=REMOVE_VALID_INVITATION_EXPIRY
```

Dry-run prints aggregate counts only. Apply selects only retained, active, unexpired
Application invitations with numeric legacy expiries. The two invitation indexes are
updated in one conditional transaction with an audit and a reporting-only outbox event.
The transaction compares the existing invitation maps and expiry, removes both TTLs,
sets `expiryPolicy: "none"` / `expiresAt: null`, and preserves the current token, family
identity, child membership and all Application records. A concurrent resend, sibling
addition or deleted index produces a conflict; re-read and rerun, never force an old
snapshot. Reruns skip permanent links. Missing or already expired/revoked links require
the existing deliberate renewal flow; they must not be resurrected by the migration.

Confirm a subsequent dry-run has no candidates, both indexes agree and have no TTL,
Application metadata/digests are unchanged, the audit exists, and reporting-only work
has drained. No replacement email or OTP is sent by this script. Old email copy can
still mention the former date; the retained URL now follows the stored lifetime.

Do not roll back to a backend that treats null expiry as expired after migration.
Prefer a forward fix preserving `invitation-access.mjs`. If a full rollback is needed,
use the restricted backup/audit previous expiries and conditional updates on only the
unchanged migrated tokens; assess dates that have since passed before restoring them.
Do not restore a table over live production or re-enable a revoked/replaced token.

## 8 November local reporting and encrypted-alert repair

These changes are preserved in the separate local branch
`codex/rosewood-operations-repairs-20261108`, not the acceptance candidate and not
production. The commands below require that separate implementation. Do not run them
from the acceptance release or claim they are deployed. Its
`backend/OPERATIONS-REPAIRS-REVIEW.md` records the remaining review and test requirements.

**Application-link request reporting:** `GoogleSheetsStore` now knows the exact eleven
`ApplicationLinkRequests` headers and creates that missing operations tab before writing.
The rebuild has a dedicated mode which scans only authoritative `application_request`
records, deduplicates by request ID and upserts that tab. It does not enqueue or replay
business requests, OTP or email. With the existing authorised runtime configuration:

```sh
node scripts/rebuild-google-projections.mjs --requests-only
node scripts/rebuild-google-projections.mjs --requests-only --apply --confirm=REBUILD_GOOGLE_PROJECTIONS
```

Inspect the first dry-run count before applying. Compare source request IDs/counts with
the resulting reporting rows and confirm fresh requests project successfully. Retained
OUTBOX_FAILED records remain historical evidence; the script does not delete or mark
them recovered. Record which failures were reconciled only after checking the projection.
Do not use a full outbox replay to repair these rows.

**CloudWatch/Backup alerts:** the template changes only the security-topic encryption
reference from `alias/aws/sns` to a new retained/rotating key with scoped service grants.
Existing records, audit, staging and SES-feedback keys are unchanged. Inspect the change
set and test actual CloudWatch notification delivery to the confirmed subscribers after
release; an OK alarm alone is not delivery evidence. Verify Backup notification permission
as well. The local lint run has the same four baseline warnings and no errors.

Reference: [SNS key management](https://docs.aws.amazon.com/sns/latest/dg/sns-key-management.html)
and [AWS Backup notifications](https://docs.aws.amazon.com/aws-backup/latest/devguide/backup-notifications.html).

## Offer correction/signing recovery

Clear the approved hash to stop new issues while
retaining existing family access. Correction holds never rewrite accepted text. Unsigned
offers may be withdrawn/reissued; changes to already signed agreements require separate
review. Pending additional recipients show Waiting for primary guardian acceptance and
have no usable link/task until the primary has accepted their selected children. Failed
sends use existing outbox retries; do not reissue the family to retry email. Review family
revision conflicts by reopening the child; duplicate completed signatures remain idempotent.

## Offer verified but family record unavailable

See [portal access recovery](post-offer/PORTAL-ACCESS-RECOVERY-2026-11-08.md).
A successful offer OTP does not require the historic Application invitation index.
If that index is absent, use the active offer task’s explicit child graph, preserving
contact and expiry checks; do not recreate old invitation tokens or issue a duplicate
offer. After a loading failure, retain the verified session and retry the family view.
Never make an already-consumed OTP reusable.

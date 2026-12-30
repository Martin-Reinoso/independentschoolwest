# V6 Form And Data Evolution

> [2028 intake release and recovery guidance](NEW-INTAKE-2028.md) · New EOIs 2026.39 and Applications 2026.40. Earlier entries below describe prior releases. Existing offers remain separate.

Current release: [offer acceptance Slack notifications and clause 1.1 wording](post-offer/OFFER-SLACK-NOTIFICATIONS-2026-11-08.md). Agreement 2026.7; EOI 2026.36 / Application 2026.37 preserve question contracts.

Previous wording clarification: [founding-year tuition reduction](post-offer/FOUNDING-YEAR-WORDING-2026-11-08.md). Agreement 2026.6; EOI 2026.35 / Application 2026.36 preserve all question contracts.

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


## 8 November 2026 family portal session integration

The local candidate adds a computed overview over existing invitation/Application/offer
relationships, not a new family-data entity. Scoped handoff sessions add `portalAnchor`
and inherit the original verified session's absolute expiry. Derived editing/status
sessions preserve that anchor. No Application answers, signatures or revisions are
changed by the overview or handoff. See [access and revocation](backend/FAMILY-PORTAL.md).

## 8 November 2026 separate offer entities

Local candidate only: OFFER_FAMILY, OFFER, OFFER_APPLICATION and OFFER_TASK entities plus immutable ISSUED and SIGNATURE records use an independent agreement contract. Their transactions condition-check the source Application but never write its answers, revisions or signatures. Restricted Drive artifacts use enrolment_offer workflow properties. No EOI/Application form definition or Sheet projection changes. See [storage and recovery map](POST-OFFER-IMPLEMENTATION-2026-11-08.md).


## Reviewed family communication records (2026-09-03)

The prepared application-review email is stored outside the Application answer model:

- `FAMILY_COMM#{messageId} / MASTER`: family invitation, selected application IDs,
  template ID/revision, rendering variant, content hash, review/send actors and times,
  operation ID and lifecycle status.
- `FAMILY_COMM#{messageId} / RECIPIENT#{copyId}`: one restricted recipient identity,
  exact reviewed subject, HTML and plain text, copy hash, SES state and delivery time.
- `INVITE_ID#{invitationId} / FAMILY_COMM#{messageId}`: family-history index containing
  operational metadata but not the recipient body.
- `APP#{applicationId} / FAMILY_COMM#{messageId}`: a link that makes the same master
  communication visible from each selected child application.
- `OUTBOX / PENDING#{createdAt}#{eventId}`: one private SES operation per recipient,
  created only by the reviewed-send transaction.
- `AUDIT`: preview, review, application-link and queued-send evidence with staff actor
  and bounded metadata.

Review creates the complete master/copy/index/link graph transactionally. Send
conditionally changes the graph from `reviewed` to `sent` and creates every recipient
outbox item and audit event in the same transaction. Recipient delivery updates are
ranked independently so late SES events cannot overwrite stronger evidence. The
application `CURRENT` item and immutable answer revisions are not transaction members.
There is no Google Sheets projection or answer-schema migration for these records.

## Prospective-family planning records (2026-09-02)

These staff-only entities are independent of the immutable EOI/Application answer maps:

- `PROSPECT#{familyId} / PROFILE` (`prospect_family`): contact identity, explicit
  contact permission, planning status/source, ownership, follow-up, restricted notes,
  timestamps, staff actors, archive state and optimistic revision.
- `PROSPECT#{familyId} / CHILD#{childId}` (`prospect_child`): optional child name,
  intended entry year/level, optional deliberate Application link, link actor/time and
  optimistic revision.
- `PROSPECT_APP_LINK#{applicationId} / META` (`prospect_application_link`): a conditional
  uniqueness claim that prevents one Application being counted against multiple
  prospective children.
- `PROSPECT_EMAIL#{sha256(normalizedEmail)} / META` (`prospect_email_index`): an atomic
  duplicate-prevention claim containing no raw email in its key or value.

Prospect writes and audit events are transactional. Linking updates only the planning
child and uniqueness claim; it never writes `APP#{applicationId} / CURRENT`, an
Application revision, an invitation, an outbox item or a Google Sheet. Archiving is
non-destructive and removes the record from active forecasting. Restore these entities
with the authoritative main/audit DynamoDB recovery boundary, not from Anne-Marie's or
any later spreadsheet.

## Staff document-preview access (2026-09-01)

No application or document entity is added or changed. An authenticated preview reads
the existing application document reference, revalidates the authoritative Drive file
and creates a temporary encrypted S3 viewing copy under
`pending/staff-preview/{non-identifying SHA-256}`. Two presigned GET capabilities
(inline and attachment) expire after five minutes; the existing one-day lifecycle is a
cleanup backstop. `staff.document_previewed` is appended to the restricted audit table
with staff actor, application, category, MIME type and size, but no Drive ID, S3 key or
presigned URL. EOI `2026.24` and Application `2026.25` retain the exact preceding answer
contracts and pin only the updated interfaces.

## Case-management records (2026-08-30)

- `APP#{applicationId} / CASE#REVIEW`: optimistic-versioned staff review status, bounded checklist and internal note.
- `APP#{applicationId} / CASE_MESSAGE#{messageId}`: draft/sent state, permitted recipient, purpose, reviewed content, staff actors and SES delivery state.
- `MEETING_SERIES#{seriesId}`: staff-created title, host, location, duration and open/closed state.
- `MEETING_SERIES#{seriesId} / SLOT#{startsAt}#{slotId}`: available/booked slot; booking uses a conditional transaction.
- `MEETING_INVITE#{tokenHash}` and `MEETING_INVITE_ID#{invitationId}`: expiring private invitation and restricted index.
- `MEETING_SERIES#{seriesId} / BOOKING#{bookingId}`: confirmed booking linked to the unchanged application identifier.
- `MEETING_INVITE_SCOPE#{scopeHash}`: conditional uniqueness guard for one active invitation per application, schedule and recipient email; stores no raw email.

Changing a booked time updates the existing `BOOKING` revision and its bounded previous-time history, marks the replacement slot booked, releases the former slot and updates both invitation indexes in one transaction. The application record and submitted revisions are not part of that transaction. Invitation expiry is extended to the booked meeting time so the invited email can re-authenticate and manage the booking. There is no family delete/cancel mutation.

These records are append-only or independently versioned. No case operation updates `APP#{applicationId} / CURRENT`.

## Purpose

This is the operating contract for changing Rosewood enrolment questions without
losing, silently reinterpreting or overwriting family information. It applies before
any real family-facing change to EOI or Application for Enrolment.

DynamoDB is the authoritative record store. Google Sheets remain replaceable reporting
projections, not the source of truth. Google Drive remains the authoritative file store
for submitted snapshots, uploads and signatures.

## Permanent Record Identity

Every EOI and application records:

- `schemaVersion`: the storage shape used by the service;
- `formVersion`: the immutable question/validation contract used by that family;
- `formDefinitionHash`: the SHA-256 hash of that exact contract.

The definitions are in `backend/form-definitions.mjs` and are also stored once in
DynamoDB under `FORM#workflow#formVersion`. An existing definition must never be edited
in place. Its hash makes accidental reuse of a version identifier fail closed.
The deployment build also verifies the pinned SHA-256 hashes of the family HTML,
JavaScript, CSS, policy projection and original policy assets, so a question,
interaction or approved policy cannot change without updating the form contract and
deliberately creating a new version.

Current launch contracts:

```text
EOI:                      rosewood-eoi-2026.28
Application:              rosewood-application-2026.29
Application-link request: rosewood-application-link-request-2026.1
Community enquiry:       rosewood-community-enquiry-2026.1
```

Community enquiries are independent public records rather than EOI/Application answer
maps. Each record still carries `schemaVersion`, `formVersion` and
`formDefinitionHash`. The immutable contract is in
`backend/community-enquiry-contract.mjs`. Adding, removing or reinterpreting its fields
or options requires a new community-enquiry version; older records retain their
original values and definition hash. These records have no Google Sheets projection.

The original `2026.1`, `2026.2`, `2026.3` and `2026.4` contracts and validators remain
addressable for existing records.
The `2026.2` release changes document-upload interaction and transport without changing
question meaning, required answers or stored answer keys. Existing `2026.1`
applications use the corrected uploader and remain pinned to their original contract;
records created under that release remain pinned to `2026.2`. The `2026.3` release
adds exact-three client validation for the existing decision-influences rule, translates
server validation into field/section guidance and preserves an unsigned drawing during
in-form navigation. It does not change stored answer keys or reinterpret earlier data.
The `2026.4` release clarifies that an additional guardian's general contact preference
does not suppress the required transactional signing request, and corrects family-facing
status labels so `pending_signatures` is never presented as Completed. No stored answer
key is removed or reinterpreted. New records receive `2026.4`.
The `2026.5` release adds the approved three-policy reader and updates the
additional-guardian request email without changing any question, answer key,
validation rule, session boundary or signature-security control. It pins all reader,
Word and PDF assets. New records receive `2026.5`; existing records remain pinned to
their earlier contracts.
The `2026.6` release makes additional-guardian contact permission explicit and
authoritative. It separates contact permission, signature requirement, current signing
email, historical emails, request generation/delivery/open/verification, signature
completion, signed revision, revocation and staff review. A prohibited guardian cannot
receive an automated request. Pending email correction is a conditional state change on
the same submitted application and frozen revision; it is not a draft edit or new form
revision. Earlier `2026.1` to `2026.5` definitions and hashes remain immutable.
The `2026.7` release introduces the revised student, education, citizenship, needs,
medical, guardian and Conditions contract. It removes fee responsibility, the
application survey and previous-school permission from the visible/required
Application contract; adds previous-attendance, interrupted-schooling, formal-
assessment, adjustment, Medicare-reference, split insurance and conditional student
Health Care Card fields; makes guardian marital status/religion and doctor phone
required; and makes guardian ethnicity optional. The server sets the signing date.
Editable `2026.1`-`2026.6` applications are upgraded transactionally on their next
verified open, preserving every existing answer and adding an immutable upgrade
revision/audit event. Submitted applications and their definitions never upgrade.
The `2026.8` release changes the shared family interface package and the Application
contract. It removes the previous-attendance/institution/year-level questions from the
active interface and required list, moves interrupted schooling into Student Details,
combines address-sharing and Home Care Arrangement with Student Primary Address, hides
direct-invitation source metadata from families, preserves the family selector after
Save and continue later, and adds eleven optional survey fields. Retired answers remain
in existing revisions and answer maps; V6.8 guardian review omits them. Survey answers
append to the Conditions projection. The EOI question contract is unchanged, but its
form version advances to `2026.8` because it shares the newly pinned frontend assets.
The `2026.9` release preserves the exact V6.8 Application data contract and adds
optional Google Places suggestions above the existing student and guardian address
fields. A selected result writes only to the existing address, suburb, state, postcode
and country keys. No Google-specific identifier, coordinate, search term or additional
storage column is introduced. Manual entry remains the fallback. The EOI questions are
unchanged and advance to `2026.9` only because the family frontend assets are repinned.
The `2026.10` release preserves both V6.9 data contracts. It extends the same optional
Google Places helper to the EOI primary-contact address, populating only the existing
address, suburb, state, postcode and country keys. The EOI state selector converts a
Google short state code such as `VIC` to its existing long option such as `Victoria`.
Application advances to `2026.10` only because it shares the repinned family assets.
No schema, validation, projection column or stored Google identifier is introduced.
The `2026.11` release preserves both V6.10 data contracts and answer keys. It corrects
the active occupation catalogue and removes fee payment, photography/social-media and
Grade 12 withdrawal clauses from the active Parent / Carer commitments. The frontend
selects catalogues and wording by the record's pinned form version, so V10 and earlier
drafts remain renderable exactly as saved. EOI advances to V11 because it shares the
repinned family asset and adds a stable client idempotency key; the backend also stores
EOI idempotency atomically. No existing definition is edited in place.
The `2026.12` release preserves both V6.11 data contracts and answer keys. It clarifies
that the required Immunisation History Statement applies regardless of the child's
vaccination status and gives the official Health Victoria link a stronger visible link
treatment. The EOI questions remain unchanged and advance to `2026.12` only because
the shared family HTML, JavaScript and CSS assets are repinned. No validation, storage,
projection, consent or submission behaviour changes.
The `2026.13` release preserves both V6.12 data contracts and answer keys. It fixes the
shared document uploader so selecting a genuine replacement clears completed failed
attempts and their stale page/card warnings for that category before the new transfer
begins. Cancellation, successful uploads, active transfers and failures in other
categories are preserved. EOI advances only because it shares the repinned family HTML
and JavaScript. No schema, answer, validation, projection or storage contract changes.
The `2026.14` release changes the active Application question/validation contract. It
requires Medicare expiry as month/year, changes the conditional other-child count to a
positive whole number, updates approved labels/needs guidance, changes Reports Attached
to Yes/N/A, removes Year 6 and two schools from new catalogue choices, and makes Other
Languages free text. Editable older drafts upgrade conditionally: Reports Attached No
becomes N/A, a full Medicare date retains its year/month, and 7+ becomes 7. The upgrade
records the changed keys and normalized fields while preserving every other answer.
Submitted records and signature evidence never upgrade. EOI advances because it shares
the repinned frontend and entry/school catalogues.
The `2026.15` release changes only the family-facing other-children wording, its exact
validation guidance and field-targeted navigation. The stored `future_siblings` and
`future_sibling_count` keys, required/conditional rules, numeric range, projections and
submission semantics are unchanged. Editable older applications upgrade through the
existing conditional definition transaction without answer transformation. Submitted
records and signature evidence remain pinned to their original definition. EOI
advances only because it shares the repinned family frontend assets.
The Application `2026.16` release changes only the guardian signing interface and its
cache-pinned family entry assets. The read-only signature date is derived from
`Australia/Melbourne` instead of UTC. It preserves the V6.15 question, validation,
answer, projection, submission and signature-evidence contract. EOI remains at
`2026.15`; submitted records remain pinned and editable older drafts retain every
answer when upgraded through the existing conditional transaction.
The EOI `2026.16` and Application `2026.17` releases preserve their preceding question,
required-field, answer, projection and submission contracts. They repin the family and
staff assets for the staff-only invitation-access recovery interface. The application
browser adds V6.17 to its supported immutable versions; editable older drafts upgrade
through the existing conditional definition transaction without transforming answers.
Submitted records and signature evidence remain pinned. Renewing access is operational
metadata and does not create an application revision or alter its stored form version.

The EOI `2026.17` and Application `2026.18` releases again preserve those complete
question, answer, validation, projection and signature-evidence contracts. They pin the
new public request gateway and staff request-list assets. Application-link requests are
a separate immutable contract and entity, not a shortened EOI. Each request records its
request ID, contract version/hash, normalized recipient email and hash, parent/guardian
name, timestamps, outcome and retained invitation/application relationship. The
email-hash index is a duplicate-prevention and recovery index; it must not be used to
infer or create an EOI relationship. Existing EOI, Application, draft, submission and
signature records are not migrated or rewritten.

The EOI `2026.18` and Application `2026.19` releases preserve the complete preceding
question, answer, validation, projection, submission and signature-evidence contracts.
They repin the staff assets for the read-only enrolment-planning view. The dashboard
summary now projects existing `entry_year` and `entry_level` answers alongside
non-sensitive operational status fields; it does not add, rename, transform or infer an
application answer. Existing records, drafts, submissions and signatures are not
migrated or rewritten.

The EOI `2026.19` and Application `2026.20` releases preserve the complete V6.19
question, answer, validation, projection, submission and signature-evidence contracts.
They repin the browser and staff assets for the read-only Admissions overview. The
backend derives `planningStage`, `attention`, invitation-delivery status and aggregate
`planningSummary` values at request time from existing authoritative records. These
values are response projections, not application answer keys, are not written to
Google Sheets and do not create a migration. Existing drafts retain every answer;
submitted applications and signature evidence remain pinned and unchanged.

The EOI `2026.20` and Application `2026.21` releases preserve the complete V6.20
question, answer, validation, projection, submission and signature-evidence contracts.
They repin the staff assets after adding a response-only `parentGuardianName` to each
authorised application dashboard row and displaying it with the existing invitation
email in Enrolment planning. No answer key, DynamoDB entity, Google Sheet column or
submitted record is migrated. The aggregate `planningSummary` and Admissions overview
continue to omit contact details.

The EOI `2026.21` and Application `2026.22` releases preserve the complete V6.21
question, answer, validation, projection, submission and signature-evidence contracts.
They repin the browser/staff assets for response-only planning record categories and
application-created-date sorting. `recordCategory` is derived only for the authorised
dashboard response from an explicit stored test category, a synthetic/test identity
prefix, an `example.test` domain or a `+test`, `+synthetic` or `+canary`-style email
marker. It is not stored, projected to Sheets or used for admissions. Existing records,
drafts, submissions and signatures are not migrated or rewritten.

Acceptance, Decline and the Enrolment Agreement must receive their own independent
version series when their backends are built. They must not reuse the Application
contract.

## Application Draft Behaviour

The browser sends the visible answers together with the record's form version and
definition hash. The service:

1. reads the authoritative current application;
2. verifies the expected revision and pinned form contract;
3. sanitizes only the incoming fields against that contract;
4. merges incoming values into the existing answer map;
5. preserves omitted and retired fields;
6. atomically writes the new current state and a full immutable answer revision.

Therefore removing a question from a future page does not erase an earlier answer.
Sending an explicit empty value can record that a currently visible answer was cleared;
simply omitting a field cannot delete it.

Each acknowledged create, start, autosave, manual save and submission state has an
append-only `APP#applicationId / REV#revision#kind` record. The staff portal lists the
history without returning all sensitive values, and fetches one selected historical
snapshot through a separately authorised and audited request.

The final submitted Drive JSON snapshot also contains the form version, definition
hash, schema version, revision and revision hash. Signatures continue to bind to the
frozen submitted revision.

Post-submission signer-control changes are stored outside the frozen answer revision in
the application's versioned `signerControls` state. They cannot alter submitted answers
or the primary signature. `signatureControlRevision` provides the compare-and-swap
boundary for correction, resend and staff permission changes. Every prior signing task
is revoked transactionally before a replacement task becomes current.

Each signer control stores `contactPermission`, `signatureRequired`, `currentEmail`,
restricted `previousEmails`, request generation and task hash, generated/sent state,
SES-acceptance status/time, opened/verified/completed times, signed document revision,
revocation time, and authorised permission-change attribution. The application stores
`requiresStaffReview` and `oneSignatureExplanation`. Family status projections mask
email addresses and never include history; authorised staff detail may return the
restricted history and audit attribution.

## Rules For Changing Questions

Create a new form version whenever any of these changes:

- a field is added, removed or renamed;
- wording changes the meaning of a question;
- an option is added, removed or reinterpreted;
- required/optional status changes;
- conditional display or required logic changes;
- validation, normalization or storage meaning changes;
- a repeated group or maximum count changes.

For a new version:

1. keep the old definition and validator in code;
2. add a new immutable definition and a dedicated validator mapping;
3. keep or add a browser renderer that supports every editable version;
4. add compatibility tests for both the old and new versions;
5. make new invitations use the new version only after deployment;
6. let existing applications continue under their pinned old version;
7. never make a newly required question retroactively required for an old application;
8. rebuild Sheets only after verifying the authoritative records and headers.

If an old renderer or validator cannot safely be retained, the service must block that
record with `FORM_VERSION_UNSUPPORTED` rather than process it under newer rules. Staff
must then perform an explicit, documented migration or assist the family; silent
conversion is prohibited.

## Migration Policy

Migration is required only when meaning or structure must change for an existing
record. It must be explicit, idempotent and auditable. Preserve the pre-migration
revision and record the source/target versions, transformed fields, operator and time.
Do not delete the source answer.

The initial V6 version backfill is dry-run by default:

```text
pnpm migrate-form-versioning -- --table=TABLE_NAME
pnpm migrate-form-versioning -- --table=TABLE_NAME --apply
```

Before `--apply`:

1. verify the AWS account and Sydney region;
2. create and verify a pre-migration backup for the main and audit tables;
3. record aggregate counts only;
4. run the dry run;
5. deploy code that can read both legacy and versioned records;
6. apply the migration;
7. verify zero unversioned EOI/application records and open a synthetic history entry.

The backfill pins existing records to the launch contract and creates one immutable
`migrated` baseline for each existing application without printing family answers.

## Google Sheets

Application and EOI projection rows include `form_version` and
`form_definition_hash`, appended after legacy columns. Mapping functions use the
record's own `schemaVersion`, not the latest global version. A Sheet edit cannot alter
the DynamoDB record or revision history. If Sheets are damaged, use the documented
projection rebuild after verifying backups and destination workbook IDs.

## Verification Before Release

- Old/retired answers survive a partial save from a newer client.
- A stale or mismatched form version/hash is rejected without a write.
- Old records validate under their pinned contract.
- New required fields affect only the new version.
- Every accepted save has a matching immutable revision.
- Staff revision access is authorised and audited.
- Submitted snapshots and signatures retain the pinned version/hash.
- Sheet columns are appended without shifting existing data.
- Backup and restore procedures remain valid after the schema change.

## Completed signing-link release (2026-09-16)

EOI 2026.28 / Application 2026.29 pin the signing completion guidance and compatible
family client. Their question contracts equal EOI 2026.27 / Application 2026.28. All
55 preceding definition hashes are unchanged. The existing editable-record upgrade
path remains in place; this release requires no data migration or submitted-record
updates. Completion acknowledgement requires the current private task, matching email,
contact permission and matching frozen signature evidence; it grants no session.


## Application invitation lifetime — 11 October 2026

The 11 October 2026 backend-only invitation change adds `expiryPolicy: "none"`, nullable `expiresAt` and an optional `expiryRemovedAt` audit timestamp to Application invitation metadata. It removes the top-level TTL from both `INVITE#…/META` and `INVITE_ID#…/META`. This does not change a form definition, browser asset, Application answer, revision, signature or document. Legacy records retain their original expiry until explicitly migrated or renewed. Sibling writes condition on the expiry policy to reject stale pre-migration copies.

## 8 November local EOI 29 / Application 30 release

These definitions preserve EOI 28 / Application 29 question contracts and pin the staff
integration and family acceptance assets. All 57 earlier hashes are unchanged. Offer
family accounts retain recipient-scoped child mappings; a secondary account has no task
until primary acceptance activates it. Signing condition-checks and increments the family
revision and atomically creates any newly eligible tasks/outbox messages. Offer correction
status/history is operational metadata; the issued packet/signature evidence remains frozen.
No production migration is applied by this local release.

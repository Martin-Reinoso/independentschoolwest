import { ENTRY_POLICY, entryYearAllowed, previousIntake, entryErrors } from "./entry-policy.mjs";
import crypto from "node:crypto";
import { createEmailDeliveryPolicy, guardEmailOutboxStore, guardEmailSender } from "./email-delivery-policy.mjs";
import { createOfferRoutes, offerTaskAccess } from "./offer-workflow.mjs";
import { createFamilyPortal, validatePortalAnchor, portalApplicationAllowed } from "./family-portal.mjs";
import { activeInvitationAccess, invitationExpiryMs, invitationExpiryIso } from "./invitation-access.mjs";
import { APPLICATION_REQUEST_CONTRACT } from "./application-request-contract.mjs";
import { COMMUNITY_ENQUIRY_CONTRACT } from "./community-enquiry-contract.mjs";
import { buildApplicationReview } from "./application-review.mjs";
import { withOpeningNotice, applicationComplete, applicationInvitation, applicationOtp, applicationSubmitted, communityEnquiryNotification, eoiAcknowledgement, meetingBookingConfirmation, meetingBookingInvitation, offerOtp, signatureInvitation, signatureOtp, staffCaseEmail, staffOtp } from "./email-templates.mjs";
import { INTAKE_COMMUNICATION_TEMPLATE, FAMILY_COMMUNICATION_TEMPLATE, familyCommunicationContentHash, familyCommunicationVariant, renderFamilyCommunication } from "./family-communication-templates.mjs";
import { currentFormDefinition, FORM_DEFINITIONS, getFormDefinition, recordFormReference } from "./form-definitions.mjs";
import { CONTACT_PERMISSION_NO, CONTACT_PERMISSION_YES, SCHEMA_VERSION, contactPermissionAllowed, formReleaseAtLeast, normalizeEmail, safeText, sanitizeApplication, splitApplication, truthy, validateApplicationForSubmission, validateEoi } from "./schema.mjs";
import { sheetOperation } from "./google-sheets.mjs";

const DOCUMENT_CATEGORIES = ["birth_certificate", "health_and_immunisation", "school_report", "sacramental", "residency"];
const MIME_TYPES = new Set(["application/pdf", "image/png", "image/jpeg"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FAMILY_APPLICATIONS = 8;
const APPLICATION_SESSION_IDLE_MS = 90 * 60_000;
const APPLICATION_SESSION_ABSOLUTE_MS = 8 * 60 * 60_000;
const MAX_OUTBOX_ATTEMPTS = 8;
const APPLICATION_REQUEST_NETWORK_HOURLY_LIMIT = 100;
const APPLICATION_REQUEST_NETWORK_DAILY_LIMIT = 500;
const APPLICATION_OTP_NETWORK_HALF_HOURLY_LIMIT = 100;
const CASE_REVIEW_STATUSES = new Set(["not_started", "in_progress", "further_information_required", "ready_for_principal", "on_hold", "review_complete"]);
const CASE_MESSAGE_PURPOSES = new Set(["missing_document", "replacement_document", "clarification", "additional_information", "principal_meeting", "general_update"]);
const FAMILY_COMMUNICATION_STATUSES = new Set(["submitted", "staff_review_required"]);
const PROSPECT_PLANNING_STATUSES = new Set(["expected_to_apply", "possible", "future_intake", "research_needed", "not_proceeding"]);
const PROSPECT_SOURCES = new Set(["known_family", "community_connection", "event", "website", "referral", "other"]);
const PROSPECT_ENTRY_LEVELS = new Set(["Foundation (Prep)", ...ENTRY_POLICY.levels.slice(1)]);
const PROSPECT_WRITE_ROLES = ["admin", "admissions", "planning_editor"];
const MEETING_INVITATION_LIFETIME_MS = 14 * 86400_000;
const COMMUNITY_ENQUIRY_INTERESTS = new Set(COMMUNITY_ENQUIRY_CONTRACT.fields.find(field => field.id === "interest").options);
const APPLICATION_VALIDATORS = new Map(Object.keys(FORM_DEFINITIONS.application).map(formVersion => [formVersion, { sanitize: sanitizeApplication, validate: validateApplicationForSubmission }]));
const EOI_VALIDATORS = new Map(Object.keys(FORM_DEFINITIONS.eoi).map(formVersion => [formVersion, validateEoi]));

function appError(status, code, message, details) {
  return Object.assign(new Error(message), { status, code, details });
}

function sha256(value) { return crypto.createHash("sha256").update(String(value), "utf8").digest("hex"); }
function hmac(secret, value) { return crypto.createHmac("sha256", secret).update(String(value), "utf8").digest("hex"); }
function token(bytes = 32) { return crypto.randomBytes(bytes).toString("base64url"); }
function code() { return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"); }
function id(prefix) { return `${prefix}-${token(10)}`; }
function iso(now) { return new Date(now).toISOString(); }
function json(value) { return JSON.stringify(value ?? {}); }
function invitationDate(value) { return new Date(value).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Melbourne" }); }
function maskEmail(value) {
  const [local = "", domain = ""] = normalizeEmail(value).split("@");
  if (!domain) return "Not provided";
  return `${local.slice(0, 1)}${"*".repeat(Math.max(3, Math.min(8, local.length - 1)))}@${domain}`;
}

const SES_FEEDBACK_STATUS = Object.freeze({
  Send: "accepted_by_ses",
  Delivery: "delivered",
  DeliveryDelay: "delayed",
  Bounce: "bounced",
  Complaint: "complained",
  Reject: "rejected",
  RenderingFailure: "rendering_failed",
  "Rendering Failure": "rendering_failed"
});
const SES_FEEDBACK_RANK = Object.freeze({ accepted_by_ses: 10, delayed: 20, delivered: 30, bounced: 40, complained: 40, rejected: 40, rendering_failed: 40 });
const EMAIL_DELIVERY_RANK = Object.freeze({ unavailable: 0, queued: 5, accepted_by_ses: 10, delayed: 20, delivered: 30, bounced: 40, complained: 40, rejected: 40, rendering_failed: 40, send_failed: 40 });
const SIGNATURE_EMAIL_TYPES = new Set(["signature_invitation", "signature_invitation_resent", "signature_email_corrected"]);
const INVITATION_EMAIL_TYPES = new Set(["application_link_requested", "invitation", "invitation_resend", "invitation_access_renewed"]);
const DELIVERY_FAILURES = new Set(["bounced", "complained", "rejected", "rendering_failed"]);
const STAFF_PLANNING_STAGES = Object.freeze([
  { id: "not_started", label: "Not started" },
  { id: "in_progress", label: "In progress" },
  { id: "awaiting_signatures", label: "Awaiting signatures" },
  { id: "staff_review", label: "Staff review" },
  { id: "complete", label: "Application complete" }
]);
const STAFF_ATTENTION_THRESHOLDS = Object.freeze({ inactiveApplicationDays: 7, pendingSignatureDays: 3 });

function sesTag(tags, name) {
  const value = tags?.[name];
  return safeText(Array.isArray(value) ? value[0] : value, 256);
}

export function normalizeSesFeedback(message) {
  const eventType = safeText(message?.eventType || message?.notificationType, 80);
  const deliveryStatus = SES_FEEDBACK_STATUS[eventType];
  const messageId = safeText(message?.mail?.messageId, 200);
  if (!deliveryStatus || !messageId) return null;
  const detailKey = ({ Delivery: "delivery", DeliveryDelay: "deliveryDelay", Bounce: "bounce", Complaint: "complaint", Reject: "reject", RenderingFailure: "failure", "Rendering Failure": "failure" })[eventType];
  const occurredAt = safeText(message?.[detailKey]?.timestamp || message?.mail?.timestamp, 80) || new Date(0).toISOString();
  const tags = message?.mail?.tags || {};
  const workflow = sesTag(tags, "workflow") || "transactional_email";
  const messageType = sesTag(tags, "message_type") || "transactional_email";
  const recordId = sesTag(tags, "record_id");
  const eventId = sha256(`${messageId}\n${eventType}\n${occurredAt}`);
  return { eventId, eventType, deliveryStatus, deliveryRank: SES_FEEDBACK_RANK[deliveryStatus], messageId, occurredAt, workflow, messageType, recordId };
}

function latestEmailDeliveryByRecord(events) {
  return events.reduce((result, event) => {
    const recordId = safeText(event?.recordId, 256);
    const deliveryStatus = safeText(event?.deliveryStatus || event?.state, 80);
    if (!recordId || !deliveryStatus) return result;
    const candidate = { recordId, deliveryStatus, occurredAt: safeText(event?.occurredAt, 80) };
    const current = result.get(recordId);
    const timeComparison = String(candidate.occurredAt).localeCompare(String(current?.occurredAt || ""));
    if (!current || timeComparison > 0 || (timeComparison === 0 && (EMAIL_DELIVERY_RANK[deliveryStatus] || 0) > (EMAIL_DELIVERY_RANK[current.deliveryStatus] || 0))) result.set(recordId, candidate);
    return result;
  }, new Map());
}

function contactPermissionLabel(allowed) { return allowed ? "Contact permitted" : "Do not contact"; }
function signatureRequestLabel(control) {
  if (control.signatureStatus === "complete") return "Complete";
  if (!control.contactPermission) return "Signature request suppressed";
  if (["bounced", "complained", "rejected", "rendering_failed"].includes(control.deliveryStatus)) return "Delivery failed";
  if (control.deliveryStatus === "delayed") return "Delivery delayed";
  if (control.deliveryStatus === "delivered") return "Delivered";
  return ({ pending: "Signature request pending", sent: "Sent", opened: "Opened", verified: "Verified" })[control.requestStatus] || "Signature request pending";
}

function planningStage(status) {
  return ({ invited: "not_started", in_progress: "in_progress", pending_signatures: "awaiting_signatures", staff_review_required: "staff_review", submitted: "complete" })[status] || "in_progress";
}

function staffRecordCategory({ studentName = "", parentGuardianName = "", recipientEmail = "", recordCategory = "" } = {}) {
  if (recordCategory === "test") return "test";
  const syntheticName = [studentName, parentGuardianName].some(value => /^\s*(?:synthetic|test)(?:\b|[-_])/i.test(String(value || "")));
  const email = String(recipientEmail || "").trim().toLowerCase();
  const [localPart = "", domain = ""] = email.split("@");
  const testEmail = domain === "example.test" || /(?:^|[+._-])(?:synthetic|canary|test)(?:$|[+._-])/.test(localPart);
  return syntheticName || testEmail ? "test" : "family";
}

function elapsedDays(value, now) {
  const timestamp = Date.parse(value || "");
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, Math.floor((now - timestamp) / 86400_000));
}

function attentionReason(id, severity, label, detail) {
  return { id, severity, label, detail };
}

export function staffApplicationAttention(application, { invitationAccessStatus = "not_applicable", invitationDeliveryStatus = "", now = Date.now() } = {}) {
  const reasons = [];
  const status = application.status || "invited";
  const controls = application.signerControls || [];
  const invitationDeliveryRelevant = ["invited", "in_progress"].includes(status);
  const signatureDeliveryRelevant = ["pending_signatures", "staff_review_required"].includes(status);
  const pendingPermittedControls = signatureDeliveryRelevant
    ? controls.filter(control => control.contactPermission === true && control.signatureRequired !== false && control.signatureStatus !== "complete")
    : [];
  const signatureDeliveryFailed = pendingPermittedControls.some(control => DELIVERY_FAILURES.has(control.deliveryStatus));
  const signatureDeliveryDelayed = pendingPermittedControls.some(control => control.deliveryStatus === "delayed");
  if ((invitationDeliveryRelevant && DELIVERY_FAILURES.has(invitationDeliveryStatus)) || signatureDeliveryFailed) {
    reasons.push(attentionReason("email_delivery_failed", "critical", "Email delivery failed", "A current invitation or signature request could not be delivered."));
  } else if ((invitationDeliveryRelevant && invitationDeliveryStatus === "delayed") || signatureDeliveryDelayed) {
    reasons.push(attentionReason("email_delivery_delayed", "warning", "Email delivery delayed", "A current invitation or signature request has been delayed by the receiving service."));
  }
  if (["invited", "in_progress"].includes(status) && invitationAccessStatus !== "active") {
    reasons.push(attentionReason("application_access_unavailable", "critical", invitationAccessStatus === "expired" ? "Application access expired" : "Application access unavailable", "The family needs renewed private access before it can continue."));
  }
  if (status === "in_progress") {
    const inactiveDays = elapsedDays(application.updatedAt || application.createdAt, now);
    if (inactiveDays >= STAFF_ATTENTION_THRESHOLDS.inactiveApplicationDays) {
      reasons.push(attentionReason("application_inactive", "warning", "No recent application activity", `${inactiveDays} days since the last saved activity.`));
    }
  }
  if (status === "pending_signatures") {
    const pendingDays = elapsedDays(application.submittedAt || application.updatedAt || application.createdAt, now);
    if (pendingDays >= STAFF_ATTENTION_THRESHOLDS.pendingSignatureDays) {
      reasons.push(attentionReason("signature_outstanding", "warning", "Signature still outstanding", `${pendingDays} days since the application was submitted for signatures.`));
    }
  }
  if (status === "staff_review_required" || application.requiresStaffReview) {
    reasons.push(attentionReason("staff_review_required", "critical", "Staff review required", "The application cannot complete its ordinary signature path without staff review."));
  }
  if (status !== "invited" && (!application.values?.entry_year || !application.values?.entry_level)) {
    reasons.push(attentionReason("entry_details_missing", "notice", "Entry details incomplete", "Year of entry or entry level has not yet been provided."));
  }
  return reasons;
}

export function staffPlanningSummary(applications, generatedAt = new Date().toISOString()) {
  const stageCounts = new Map(STAFF_PLANNING_STAGES.map(stage => [stage.id, 0]));
  const entryMix = new Map();
  const attentionItems = [];
  for (const application of applications) {
    const stage = application.planningStage || planningStage(application.status);
    stageCounts.set(stage, (stageCounts.get(stage) || 0) + 1);
    const entryKey = `${application.entryYear || "missing"}\u0000${application.entryLevel || "missing"}`;
    entryMix.set(entryKey, (entryMix.get(entryKey) || 0) + 1);
    if (application.attention?.length) {
      attentionItems.push({
        applicationId: application.applicationId,
        studentName: application.studentName,
        reference: application.reference,
        entryYear: application.entryYear,
        entryLevel: application.entryLevel,
        status: application.status,
        planningStage: stage,
        updatedAt: application.updatedAt,
        reasons: application.attention
      });
    }
  }
  const severityRank = { critical: 0, warning: 1, notice: 2 };
  attentionItems.sort((left, right) => {
    const leftRank = Math.min(...left.reasons.map(reason => severityRank[reason.severity] ?? 3));
    const rightRank = Math.min(...right.reasons.map(reason => severityRank[reason.severity] ?? 3));
    return leftRank - rightRank || String(left.updatedAt || "").localeCompare(String(right.updatedAt || ""));
  });
  return {
    generatedAt,
    unit: "student_application",
    totalApplications: applications.length,
    stages: STAFF_PLANNING_STAGES.map(stage => ({ ...stage, count: stageCounts.get(stage.id) || 0 })),
    entryMix: [...entryMix.entries()].map(([key, count]) => {
      const [entryYear, entryLevel] = key.split("\u0000");
      return { entryYear: entryYear === "missing" ? "" : entryYear, entryLevel: entryLevel === "missing" ? "" : entryLevel, count };
    }).sort((left, right) => String(left.entryYear || "9999").localeCompare(String(right.entryYear || "9999"), "en", { numeric: true }) || String(left.entryLevel || "").localeCompare(String(right.entryLevel || ""))),
    attention: { total: attentionItems.length, items: attentionItems },
    thresholds: STAFF_ATTENTION_THRESHOLDS
  };
}

export function staffCohortForecast(applications = [], prospectFamilies = []) {
  const rows = new Map();
  const rowFor = (entryYear, entryLevel) => {
    const key = `${entryYear || "missing"}\u0000${entryLevel || "missing"}`;
    if (!rows.has(key)) rows.set(key, { entryYear: entryYear || "", entryLevel: entryLevel || "", applications: 0, expectedProspects: 0, possibleProspects: 0, otherProspects: 0, potentialTotal: 0 });
    return rows.get(key);
  };
  for (const application of applications.filter(record => (record.recordCategory || "family") === "family")) {
    rowFor(application.entryYear, application.entryLevel).applications += 1;
  }
  let linkedProspectChildren = 0;
  for (const family of prospectFamilies.filter(record => !record.archivedAt && record.planningStatus !== "not_proceeding")) {
    for (const child of family.children || []) {
      if (child.linkedApplicationId) {
        linkedProspectChildren += 1;
        continue;
      }
      const row = rowFor(child.entryYear, child.entryLevel);
      if (family.planningStatus === "expected_to_apply") row.expectedProspects += 1;
      else if (family.planningStatus === "possible") row.possibleProspects += 1;
      else row.otherProspects += 1;
    }
  }
  const ordered = [...rows.values()].map(row => ({ ...row, potentialTotal: row.applications + row.expectedProspects + row.possibleProspects + row.otherProspects }))
    .sort((left, right) => String(left.entryYear || "9999").localeCompare(String(right.entryYear || "9999"), "en", { numeric: true }) || String(left.entryLevel || "zzzz").localeCompare(String(right.entryLevel || "zzzz"), "en", { numeric: true }));
  return {
    unit: "student",
    rows: ordered,
    openingYear: ENTRY_POLICY.firstYear,
    openingPotential: ordered.filter(row => row.entryYear === String(ENTRY_POLICY.firstYear)).reduce((total, row) => total + row.potentialTotal, 0),
    totals: ordered.reduce((result, row) => ({ applications: result.applications + row.applications, expectedProspects: result.expectedProspects + row.expectedProspects, possibleProspects: result.possibleProspects + row.possibleProspects, otherProspects: result.otherProspects + row.otherProspects, potentialTotal: result.potentialTotal + row.potentialTotal }), { applications: 0, expectedProspects: 0, possibleProspects: 0, otherProspects: 0, potentialTotal: 0 }),
    linkedProspectChildren
  };
}

function groupProspectRecords(records = []) {
  const families = new Map(records.filter(item => item.entity === "prospect_family").map(item => [item.data.id, { ...item.data, children: [] }]));
  for (const item of records.filter(record => record.entity === "prospect_child")) {
    const family = families.get(item.data.familyId);
    if (family) family.children.push(item.data);
  }
  return [...families.values()].map(family => ({
    ...family,
    children: family.children.sort((left, right) => String(left.entryYear || "9999").localeCompare(String(right.entryYear || "9999"), "en", { numeric: true }) || String(left.entryLevel || "").localeCompare(String(right.entryLevel || "")) || String(left.name || "").localeCompare(String(right.name || "")))
  }))
    .sort((left, right) => String(right.updatedAt || right.createdAt).localeCompare(String(left.updatedAt || left.createdAt)));
}

function signerControl(app, guardianId, task = null) {
  const stored = (app.signerControls || []).find(control => control.guardianId === guardianId);
  if (stored) return stored;
  if (!task || String(app.formVersion || "").endsWith(".6")) return null;
  const index = Number(task.guardianIndex);
  return {
    guardianId,
    guardianIndex: index,
    name: `${app.values?.[`app_guardian_${index}_first`] || ""} ${app.values?.[`app_guardian_${index}_last`] || ""}`.trim(),
    contactPermission: true,
    contactPermissionValue: CONTACT_PERMISSION_YES,
    signatureRequired: true,
    signatureStatus: task.status === "signed" ? "complete" : "pending",
    currentEmail: task.email,
    taskTokenHash: task.tokenHash,
    requestGeneration: task.generation || 1,
    requestGenerated: true,
    requestSent: true,
    requestStatus: task.requestStatus || "sent"
  };
}

function signerControlAt(app, guardianIndex) {
  return (app.signerControls || []).find(control => Number(control.guardianIndex) === Number(guardianIndex)) || null;
}

function pendingElectronicControl(control) {
  return Boolean(control?.contactPermission && control?.signatureRequired && control?.signatureStatus !== "complete");
}

function slackApplicationPayload(app, type, at) {
  const controls = (app.signerControls || []).filter(control => control.signatureRequired);
  const common = {
    type,
    reference: app.reference,
    studentName: [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" "),
    signedBy: controls.filter(control => control.signatureStatus === "complete").map(control => control.name)
  };
  if (type === "signature_pending") {
    return {
      ...common,
      submittedAt: app.submittedAt || at,
      awaitingSignatures: controls.filter(pendingElectronicControl).map(control => control.name)
    };
  }
  return { ...common, completedAt: app.completedAt || at };
}

function slackStatusNotifications(slack, app, at) {
  if (app.status === "pending_signatures" && slack.pendingEnabled) {
    return [slackOutbox(slackApplicationPayload(app, "signature_pending", at), at)];
  }
  if (app.status === "submitted" && slack.completionEnabled) {
    return [slackOutbox(slackApplicationPayload(app, "application_complete", at), at)];
  }
  return [];
}

function statusContext(app) {
  return {
    applicationId: app.id,
    reference: app.reference,
    status: app.status,
    requiresStaffReview: Boolean(app.requiresStaffReview),
    submittedAt: app.submittedAt,
    signers: (app.signerControls || []).map(control => ({
      guardianId: control.guardianId,
      name: control.name,
      maskedEmail: maskEmail(control.currentEmail),
      contactPermission: contactPermissionLabel(control.contactPermission),
      signatureRequired: Boolean(control.signatureRequired),
      signatureStatus: control.signatureStatus === "complete" ? "Complete" : control.signatureStatus,
      requestStatus: signatureRequestLabel(control),
      requestGenerated: Boolean(control.requestGenerated),
      requestSent: Boolean(control.requestSent),
      requestSentAt: control.requestSentAt || "",
      openedAt: control.openedAt || "",
      emailVerifiedAt: control.emailVerifiedAt || "",
      completedAt: control.completedAt || "",
      canCorrectEmail: pendingElectronicControl(control),
      canResend: pendingElectronicControl(control)
    }))
  };
}

function projectionVersion(record, workflow) {
  const reference = recordFormReference(record, workflow);
  return { schema_version: reference.schemaVersion || SCHEMA_VERSION, form_version: reference.formVersion, form_definition_hash: reference.formDefinitionHash };
}

async function ensureDefinition(store, workflow, formVersion) {
  const definition = getFormDefinition(workflow, formVersion);
  if (!definition) throw appError(409, "FORM_VERSION_UNSUPPORTED", "This form version is not available. Contact Rosewood College before continuing.");
  if (store.ensureFormDefinition) await store.ensureFormDefinition(definition);
  return definition;
}

function requireRecordDefinition(record, workflow, request = {}) {
  const reference = recordFormReference(record, workflow);
  const definition = getFormDefinition(workflow, reference.formVersion);
  if (!definition) throw appError(409, "FORM_VERSION_UNSUPPORTED", "This form version is not available. Contact Rosewood College before continuing.", { formVersion: reference.formVersion });
  if (reference.formDefinitionHash && reference.formDefinitionHash !== definition.definitionHash) throw appError(409, "FORM_DEFINITION_MISMATCH", "The saved form contract does not match this release. No information was changed.");
  if (request.formVersion && request.formVersion !== reference.formVersion) throw appError(409, "FORM_VERSION_MISMATCH", "The form changed before this save. Refresh the application and review the saved information.");
  if (request.formDefinitionHash && request.formDefinitionHash !== definition.definitionHash) throw appError(409, "FORM_DEFINITION_MISMATCH", "The form contract changed before this save. Refresh the application and review the saved information.");
  return definition;
}

function applicationValidator(definition) {
  const validator = APPLICATION_VALIDATORS.get(definition.formVersion);
  if (!validator) throw appError(409, "FORM_VALIDATOR_UNAVAILABLE", "This saved form version cannot be processed by the current service. No information was changed.");
  return validator;
}

function changedFields(previous = {}, next = {}) {
  return [...new Set([...Object.keys(previous), ...Object.keys(next)])]
    .filter(key => JSON.stringify(previous[key]) !== JSON.stringify(next[key]))
    .sort();
}

function applicationRevision(app, { kind, values = app.values || {}, savedAt = app.updatedAt || app.createdAt, saveMode = "", changed = [] } = {}) {
  const reference = recordFormReference(app, "application");
  return {
    applicationId: app.id,
    revision: Number(app.revision || 0),
    kind,
    status: app.status || "invited",
    screen: Number(app.screen || 0),
    stage: app.currentStage || "gateway",
    percentComplete: Number(app.percentComplete || 0),
    guardianCount: Number(app.guardianCount || 1),
    emergencyCount: Number(app.emergencyCount || 2),
    savedAt,
    saveMode,
    changedFields: changed,
    values,
    ...reference
  };
}

function parseBody(event, maxBytes = 1_500_000) {
  const raw = event?.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event?.body || "{}";
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw appError(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error();
    return parsed;
  } catch { throw appError(400, "INVALID_JSON", "The request body is not valid JSON."); }
}

function headers(event) { return Object.fromEntries(Object.entries(event?.headers || {}).map(([key, value]) => [key.toLowerCase(), value])); }
function path(event) { return event?.rawPath || event?.requestContext?.http?.path || event?.path || "/"; }
function method(event) { return String(event?.requestContext?.http?.method || event?.httpMethod || "GET").toUpperCase(); }
function sourceAddress(event) { return safeText(headers(event)["cloudfront-viewer-address"] || headers(event)["x-forwarded-for"]?.split(",")[0] || event?.requestContext?.http?.sourceIp || "unknown", 100); }

function signatureBytes(dataUrl) {
  const value = safeText(dataUrl, 900_000);
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) throw appError(422, "INVALID_SIGNATURE", "Provide a valid signature drawing.");
  const bytes = Buffer.from(value.slice(value.indexOf(",") + 1), "base64");
  if (bytes.length < 100 || bytes.length > 500_000 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw appError(422, "INVALID_SIGNATURE", "The signature drawing is empty, invalid or too large.");
  return bytes;
}

export function mapEoiRow(record) {
  const v = record.values;
  return { eoi_id: record.id, submitted_at: record.submittedAt, status: record.status, primary_contact_id: record.contactId, student_id: record.studentId, language: v.eoi_language, salutation: v.eoi_title, primary_contact_first_name: v.eoi_first, primary_contact_last_name: v.eoi_last, relationship: v.eoi_relationship, email: v.eoi_email, mobile_phone: v.eoi_mobile, contact_address: v.eoi_address, suburb: v.eoi_suburb, state: v.eoi_state, postcode: v.eoi_postcode, country: v.eoi_country, student_first_name: v.eoi_student_first, student_last_name: v.eoi_student_last, date_of_birth: v.eoi_dob, gender: v.eoi_gender, religion: v.eoi_religion, entry_year: v.eoi_year, entry_year_level: v.eoi_level, current_school: v.eoi_current_school, current_year_level: v.eoi_current_year, additional_needs: v.eoi_needs, need_categories: v.eoi_need_category, family_connection: v.eoi_family_connection, other_children: v.eoi_other_children, discovery_source: v.eoi_discovery, additional_information: v.eoi_information, snapshot_file_id: record.snapshotFileId, network_fingerprint: record.networkFingerprint, reference: record.reference, ...projectionVersion(record, "eoi") };
}

export function mapApplicationRow(app) {
  return { application_id: app.id, invitation_id: app.invitationId, source_eoi_id: app.sourceEoiId, status: app.status, reference: app.reference, recipient_email: app.recipientEmail, student_id: app.studentId, student_first_name: app.values.student_first, student_last_name: app.values.student_last, created_at: app.createdAt, updated_at: app.updatedAt, submitted_at: app.submittedAt, completed_at: app.completedAt, revision: app.revision, required_signature_count: app.requiredSignatureCount || 0, completed_signature_count: app.signatures?.length || 0, snapshot_file_id: app.snapshotFileId, requires_staff_review: app.requiresStaffReview ? "Yes" : "No", one_signature_explanation: app.oneSignatureExplanation || "", signature_control_revision: app.signatureControlRevision || 0, ...projectionVersion(app, "application") };
}

export function studentRow(app, values) {
  const sacraments = Object.fromEntries(Object.entries(values).filter(([key]) => key.startsWith("sacrament_")));
  return { application_id: app.id, student_id: app.studentId, first_name: values.student_first, middle_name: values.student_middle, last_name: values.student_last, preferred_name: values.student_preferred, date_of_birth: values.student_dob, gender: values.student_gender, religion: values.student_religion, religion_other: values.student_religion_other, current_year_level: values.current_level, entry_year: values.entry_year, entry_year_level: values.entry_level, current_school: values.current_school, current_school_other: values.current_school_other, share_address_with_guardians: values.student_address_share, care_arrangement: values.care_arrangement, care_arrangement_other: values.care_other, shared_parenting_schedule: values.shared_parenting, address: values.student_address, suburb: values.student_suburb, state: values.student_state, postcode: values.student_postcode, country: values.student_country, future_siblings: values.future_siblings, future_sibling_count: values.future_sibling_count, country_of_residence: values.residence_country, country_of_birth: values.birth_country, nationality: values.nationality, ethnicity: values.ethnicity, arrival_or_return_date: values.arrival_date, residency_status: values.residency_status, australian_citizen: values.australian_citizen, residency_evidence: values.residency_evidence, visa_subclass: values.visa_subclass, visa_expiry: values.visa_expiry, previous_visa_subclass: values.previous_visa, indigenous_status: values.indigenous_status, main_language: values.main_language, other_languages: values.other_languages, additional_needs: values.additional_needs, need_categories: values.need_categories, need_other: values.need_other, health_professionals: values.professional_categories, health_professional_other: values.professional_other, reports_attached: values.reports_attached, ndis_support: values.ndis_support, court_or_parenting_orders: values.court_orders, other_relevant_information: values.other_relevant_information, parish: values.parish, sacraments_json: sacraments, medical_conditions: values.medical_conditions, other_medical_condition: values.other_medical_condition, condition_details: values.condition_details, allergy_details: values.allergy_details, anaphylaxis_risk: values.anaphylaxis_risk, anaphylaxis_device: values.anaphylaxis_device, immunisation_status: values.immunisation, humanitarian_health_check: values.humanitarian_health, doctor_name: values.doctor_name, doctor_practice_address: values.doctor_address, doctor_phone: values.doctor_phone, medicare_number: values.medicare_number, medicare_expiry: values.medicare_expiry, private_health_insurance: values.private_insurance, ambulance_cover: values.ambulance_cover, health_care_card: values.healthcare_card, previous_school_attended: values.previous_school_attended, previous_school_name: values.previous_school_name, previous_school_year_level: values.previous_school_year_level, interrupted_schooling: values.interrupted_schooling, interrupted_schooling_details: values.interrupted_schooling_details, formal_assessment: values.formal_assessment, formal_assessment_details: values.formal_assessment_details, formal_assessment_report_available: values.formal_assessment_report, current_adjustments: values.current_adjustments, rosewood_adjustments: values.rosewood_adjustments, medicare_reference_number: values.medicare_reference, private_health_insurance_provider: values.private_insurance_provider, private_health_insurance_policy_number: values.private_insurance_policy, health_care_card_number: values.student_healthcare_number, health_care_card_expiry: values.student_healthcare_expiry, ...projectionVersion(app, "application") };
}

export function guardianRow(app, guardian, index, signatureStatus = "pending") {
  const control = (app.signerControls || []).find(item => item.guardianIndex === index || item.guardianId === app.guardianIds[index]);
  const currentEmail = control?.currentEmail || guardian.email;
  return { application_id: app.id, guardian_id: app.guardianIds[index], position: index + 1, share_with_other_contacts: guardian.share, salutation: guardian.title, first_name: guardian.first, last_name: guardian.last, email: guardian.email, mobile_phone: guardian.mobile, home_phone: guardian.home, work_phone: guardian.work, relationship: guardian.relationship, contact_type: guardian.contact_type, marital_status: guardian.marital, religion: guardian.religion, sms_messaging: guardian.sms, health_care_card: guardian.healthcare, health_care_card_number: guardian.healthcare_number, health_care_card_expiry: guardian.healthcare_expiry, residential_address: guardian.address, suburb: guardian.suburb, state: guardian.state, postcode: guardian.postcode, country: guardian.country, postal_same_as_residential: guardian.postal_same, postal_address: guardian.postal_address, postal_suburb: guardian.postal_suburb, postal_state: guardian.postal_state, postal_postcode: guardian.postal_postcode, postal_country: guardian.postal_country, occupational_group: guardian.occupation_group, occupation: guardian.occupation, employer: guardian.employer, school_level_education: guardian.school_education, university_further_education: guardian.further_education, country_of_birth: guardian.birth_country, nationality: guardian.nationality, ethnicity: guardian.ethnicity, languages: guardian.languages, residency_status: guardian.residency, visa_subclass: guardian.visa_subclass, visa_expiry: guardian.visa_expiry, indigenous_status: guardian.indigenous, contact_permission: control ? contactPermissionLabel(control.contactPermission) : guardian.permission || "Yes", contact_permission_changed_at: control?.contactPermissionChangedAt || "", contact_permission_changed_by: control?.contactPermissionChangedBy || "", signature_required: control?.signatureRequired ? "Yes" : index < app.requiredSignatureCount ? "Yes" : "No", signature_status: control?.signatureStatus || signatureStatus, application_contact_email: currentEmail, previous_email_history_json: control?.previousEmails || [], email_corrected_at: control?.emailCorrectedAt || "", email_correction_requested_by: control?.emailCorrectionRequestedBy || "", signature_request_generated: control?.requestGenerated ? "Yes" : "No", signature_request_sent: control?.requestSent ? "Yes" : "No", signature_request_status: control ? signatureRequestLabel(control) : signatureStatus, signature_request_sent_at: control?.requestSentAt || "", signature_request_delivery_status: control?.deliveryStatus || (control?.requestSent ? "accepted_by_ses" : ""), signature_request_delivery_at: control?.deliveryAt || control?.requestSentAt || "", signature_request_opened_at: control?.openedAt || "", signing_email_verified_at: control?.emailVerifiedAt || "", signed_document_revision: control?.signedDocumentRevision || "", previous_link_revoked_at: control?.previousLinkRevokedAt || "", requires_staff_review: app.requiresStaffReview ? "Yes" : "No", ...projectionVersion(app, "application") };
}

export function emergencyRow(app, contact, index) {
  return { application_id: app.id, emergency_contact_id: `${app.id}-emergency-${index + 1}`, position: index + 1, first_name: contact.first, last_name: contact.last, relationship: contact.relationship, mobile_phone: contact.mobile, home_phone: contact.home, work_phone: contact.work, email: contact.email, ...projectionVersion(app, "application") };
}

export function conditionsRow(app, values) {
  const both = values.fee_option === "Both Parents / Guardian";
  const one = values.fee_option === "One Parent / Guardian";
  return { application_id: app.id, previous_school_permission: values.previous_school_permission, previous_school_name: values.previous_school_name, previous_school_address: values.previous_school_address, previous_school_interstate: values.previous_school_interstate, fee_option: values.fee_option, fee_account_recipient: both ? values.fee_both_nominee : one ? values.fee_one_nominee : "", guardian_a_name: values.fee_guardian_a, guardian_a_percentage: values.fee_guardian_a_percent, guardian_b_name: values.fee_guardian_b, guardian_b_percentage: values.fee_guardian_b_percent, fee_responsibility_date: values.fee_both_date || values.fee_one_date || values.fee_split_date, discovery_source: values.application_discovery, influence_factors: values.application_influences, previous_school_attended: values.previous_school_attended, previous_school_year_level: values.previous_school_year_level, student_commitments_accepted: values.application_student_agreement, parent_carer_commitments_accepted: values.application_parent_agreement, parent_carer_agreement_acknowledged: values.application_agreement_acknowledgement, special_aptitudes: values.application_special_aptitudes, preferred_subjects: values.application_preferred_subjects, subjects_needing_help: values.application_subjects_needing_help, hobbies_cultural_pursuits: values.application_hobbies_cultural_pursuits, sport_participation: values.application_sport_participation, extracurricular_activities: values.application_extracurricular_activities, local_library: values.application_local_library, school_attractions: values.application_school_attractions, desired_personal_qualities: values.application_desired_personal_qualities, mentoring_value: values.application_mentoring_value, intended_years: values.application_intended_years, ...projectionVersion(app, "application") };
}

function createAuditEvent({ workflow, recordId, type, at, actorType = "family", actorId = "", details = {}, stage = "", invitationId = "" }) {
  return { eventId: id("evt"), occurredAt: at, workflow, recordId, type, actorType, actorId, details, stage, invitationId, schemaVersion: SCHEMA_VERSION };
}

export function auditSheetOperation(event) {
  const common = { event_id: event.eventId, occurred_at: event.occurredAt, event_type: event.type, actor_type: event.actorType, actor_id: event.actorId, details_json: json(event.details), schema_version: event.schemaVersion };
  if (event.workflow === "eoi") return sheetOperation("eoi", "EOI Audit", { ...common, eoi_id: event.recordId }, ["event_id"]);
  if (event.workflow === "application") return sheetOperation("application", "Application Audit", { ...common, application_id: event.recordId, invitation_id: event.invitationId, stage: event.stage }, ["event_id"]);
  return sheetOperation("operations", "Audit", { ...common, workflow: event.workflow, record_id: event.recordId }, ["event_id"]);
}

function outbox(kind, payload, now) { return { id: id("out"), kind, payload, createdAt: iso(now) }; }
function emailOutbox(payload, now) { return outbox("email", payload, now); }
function sheetOutbox(operation, now) { return outbox("sheet", operation, now); }
function slackOutbox(payload, now) { return outbox("slack", payload, now); }

function emailEvent({ messageType, workflow, recordId, recipientEmail, at }) {
  return sheetOperation("operations", "Email Events", { email_event_id: id("mail"), occurred_at: at, message_type: messageType, workflow, record_id: recordId, recipient_email: recipientEmail, delivery_status: "queued", schema_version: SCHEMA_VERSION }, ["email_event_id"]);
}

function prefillFromEoi(eoi) {
  if (!eoi) return {};
  const v = eoi.values;
  return {
    student_first: v.eoi_student_first, student_last: v.eoi_student_last, student_dob: v.eoi_dob, student_gender: v.eoi_gender,
    student_religion: v.eoi_religion, ...(entryYearAllowed(v.eoi_year) && ENTRY_POLICY.levels.includes(v.eoi_level) ? { entry_year: v.eoi_year, entry_level: v.eoi_level } : {}), current_school: v.eoi_current_school,
    current_level: v.eoi_current_year, additional_needs: v.eoi_needs, need_categories: v.eoi_need_category,
    app_guardian_0_title: v.eoi_title, app_guardian_0_first: v.eoi_first, app_guardian_0_last: v.eoi_last,
    app_guardian_0_email: v.eoi_email, app_guardian_0_mobile: v.eoi_mobile, app_guardian_0_relationship: v.eoi_relationship,
    app_guardian_0_address: v.eoi_address, app_guardian_0_suburb: v.eoi_suburb, app_guardian_0_state: v.eoi_state,
    app_guardian_0_postcode: v.eoi_postcode, app_guardian_0_country: v.eoi_country
  };
}

function invitationApplicationIds(invitation) {
  return [...new Set([...(Array.isArray(invitation?.applicationIds) ? invitation.applicationIds : []), invitation?.applicationId].filter(Boolean))];
}

export function additionalGuardianSignatureRecipients(values, guardianCount, formVersion = currentFormDefinition("application").formVersion) {
  const recipients = [];
  for (let index = 1; index < Math.max(1, Math.min(6, Number(guardianCount || 1))); index += 1) {
    const permission = values[`app_guardian_${index}_permission`];
    if (!contactPermissionAllowed(permission, formVersion)) continue;
    const email = normalizeEmail(values[`app_guardian_${index}_email`]);
    if (email) recipients.push({ index, email, firstName: safeText(values[`app_guardian_${index}_first`], 120), contactPermission: true, signatureRequired: true });
  }
  return recipients;
}

export function guardianSignaturePlan(values, guardianCount, guardianIds = [], formVersion = currentFormDefinition("application").formVersion) {
  const controls = [];
  for (let index = 0; index < Math.max(1, Math.min(6, Number(guardianCount || 1))); index += 1) {
    const permission = index === 0 || contactPermissionAllowed(values[`app_guardian_${index}_permission`], formVersion);
    controls.push({
      guardianId: guardianIds[index],
      guardianIndex: index,
      name: [values[`app_guardian_${index}_first`], values[`app_guardian_${index}_last`]].filter(Boolean).join(" "),
      currentEmail: normalizeEmail(values[`app_guardian_${index}_email`]),
      previousEmails: [],
      contactPermission: permission,
      contactPermissionValue: index === 0 ? CONTACT_PERMISSION_YES : values[`app_guardian_${index}_permission`],
      signatureRequired: true,
      signatureStatus: index === 0 ? "complete" : permission ? "pending" : "suppressed",
      requestGenerated: false,
      requestSent: false,
      requestStatus: index === 0 ? "complete" : permission ? "pending" : "suppressed",
      requestGeneration: 0
    });
  }
  return controls;
}

async function getInvitationApplications(store, invitation) {
  return (await Promise.all(invitationApplicationIds(invitation).map(applicationId => store.getApplication(applicationId)))).filter(Boolean);
}

export async function createApplicationInvitation({ store, recipientEmail, firstName = "", lastName = "", sourceEoiId = "", createdBy = "staff-cli", applicationUrl, clock = () => Date.now(), invitationSource = "staff_direct", applicationRequestContext = null }) {
  const now = clock();
  const definition = await ensureDefinition(store, "application", currentFormDefinition("application").formVersion);
  const email = normalizeEmail(recipientEmail);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw appError(422, "INVALID_EMAIL", "Provide a valid recipient email.");
  const eoi = sourceEoiId ? await store.getEoi(sourceEoiId) : null;
  if (sourceEoiId && !eoi) throw appError(404, "EOI_NOT_FOUND", "The requested EOI was not found. No invitation was created.");
  if (eoi && eoi.values.eoi_email !== email) throw appError(409, "EOI_EMAIL_MISMATCH", "The invitation email must match the linked EOI email unless the EOI is corrected first.");
  if (!eoi && !safeText(firstName, 120)) throw appError(422, "PARENT_NAME_REQUIRED", "Enter the parent or guardian first name.");
  const rawToken = token();
  const invitationId = id("invite");
  const applicationId = id("app");
  const contactId = eoi?.contactId || id("contact");
  const studentId = eoi?.studentId || id("student");
  const values = { ...prefillFromEoi(eoi) };
  if (!eoi) Object.assign(values, { app_guardian_0_first: firstName, app_guardian_0_last: lastName, app_guardian_0_email: email });
  const createdAt = iso(now);
  const expiresAt = null;
  const tokenHash = sha256(rawToken);
  const displayFirst = eoi?.values.eoi_first || firstName;
  const displayLast = eoi?.values.eoi_last || lastName || "";
  const formReference = { formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
  const source = eoi ? "staff_eoi_linked" : invitationSource;
  const invitation = { id: invitationId, applicationId, applicationIds: [applicationId], familyRevision: 0, contactId, studentId, recipientEmail: email, firstName: displayFirst, lastName: displayLast, sourceEoiId: sourceEoiId || "", invitationSource: source, status: "active", createdAt, expiryPolicy: "none", expiresAt, firstSentAt: createdAt, lastSentAt: createdAt, sendCount: 1, tokenHash, ...formReference };
  const application = { id: applicationId, invitationId, sourceEoiId: sourceEoiId || "", invitationSource: source, contactId, studentId, recipientEmail: email, status: "invited", revision: 0, values, guardianCount: 2, emergencyCount: 2, documents: {}, signatures: [], guardianIds: [id("guardian"), id("guardian")], createdAt, updatedAt: createdAt, ...formReference };
  const invitationUrl = `${applicationUrl}${applicationUrl.includes("?") ? "&" : "?"}workflow=application&invite=${encodeURIComponent(rawToken)}`;
  const studentFirst = eoi?.values.eoi_student_first || "";
  const studentLast = eoi?.values.eoi_student_last || "";
  const studentName = [studentFirst, studentLast].filter(Boolean).join(" ");
  const requested = source === "public_application_request";
  const message = withOpeningNotice(applicationInvitation({ firstName: displayFirst, studentName, entryLevel: values.entry_level || "", entryYear: values.entry_year || "", invitationUrl, expiresAt: null, linked: Boolean(eoi), requested }), definition.formVersion);
  const audit = createAuditEvent({ workflow: "operations", recordId: applicationId, type: eoi ? "application.invited_from_eoi" : requested ? "application.request_link_invitation_created" : "application.invited_directly", at: createdAt, actorType: requested ? "public" : "staff", actorId: requested ? contactId : createdBy, details: { invitationId, sourceEoiId: sourceEoiId || null, invitationSource: source } });
  const operations = [
    sheetOperation("operations", "Contacts", { contact_id: contactId, email, first_name: displayFirst, last_name: displayLast, mobile_phone: eoi?.values.eoi_mobile || "", source: eoi ? "eoi" : requested ? "public_application_request" : "direct_invitation", created_at: eoi?.submittedAt || createdAt, updated_at: createdAt, schema_version: SCHEMA_VERSION }, ["contact_id"]),
    sheetOperation("operations", "Application Invitations", { invitation_id: invitationId, application_id: applicationId, application_ids_json: [applicationId], recipient_contact_id: contactId, recipient_email: email, student_id: studentId, source_eoi_id: sourceEoiId, invitation_source: source, status: "active", created_at: createdAt, expires_at: invitationExpiryIso(invitation), first_sent_at: createdAt, last_sent_at: createdAt, send_count: 1, ...projectionVersion(application, "application") }, ["invitation_id"]),
    sheetOperation("operations", "Progress", { application_id: applicationId, current_stage: "gateway", status: "invited", revision: 0, last_activity_at: createdAt, percent_complete: 0, ...projectionVersion(application, "application") }, ["application_id"]),
    sheetOperation("application", "Applications", mapApplicationRow(application), ["application_id"]),
    auditSheetOperation(audit),
    emailEvent({ messageType: "application_invitation", workflow: "application", recordId: applicationId, recipientEmail: email, at: createdAt })
  ];
  if (studentName) operations.splice(1, 0, sheetOperation("operations", "Students", { student_id: studentId, first_name: studentFirst, last_name: studentLast, date_of_birth: eoi?.values.eoi_dob || "", source: "eoi", created_at: eoi?.submittedAt || createdAt, updated_at: createdAt, schema_version: SCHEMA_VERSION }, ["student_id"]));
  if (eoi) operations.push(sheetOperation("operations", "Workflow Links", { link_id: id("link"), source_workflow: "eoi", source_record_id: sourceEoiId, target_workflow: "application", target_record_id: applicationId, linked_by: createdBy, linked_at: createdAt, prefill_fields_json: Object.keys(values), ...projectionVersion(application, "application") }, ["link_id"]));
  let applicationRequest = null;
  let requestEmailIndex = null;
  let idempotency = null;
  if (applicationRequestContext) {
    applicationRequest = { id: applicationRequestContext.requestId, parentGuardianName: applicationRequestContext.parentGuardianName, recipientEmail: email, emailHash: applicationRequestContext.emailHash, status: "invitation_queued", outcome: "created", invitationId, applicationId, contactId, requestedAt: applicationRequestContext.requestedAt, networkFingerprint: applicationRequestContext.networkFingerprint, formVersion: APPLICATION_REQUEST_CONTRACT.formVersion, formDefinitionHash: APPLICATION_REQUEST_CONTRACT.definitionHash, schemaVersion: APPLICATION_REQUEST_CONTRACT.schemaVersion };
    requestEmailIndex = { emailHash: applicationRequestContext.emailHash, invitationId, applicationId, contactId, firstRequestId: applicationRequest.id, latestRequestId: applicationRequest.id, firstRequestedAt: applicationRequest.requestedAt, lastRequestedAt: applicationRequest.requestedAt, requestCount: 1 };
    idempotency = applicationRequestContext.idempotency;
    operations.push(sheetOperation("operations", "Application Link Requests", { request_id: applicationRequest.id, requested_at: applicationRequest.requestedAt, parent_guardian_name: applicationRequest.parentGuardianName, recipient_email: email, status: applicationRequest.status, outcome: applicationRequest.outcome, invitation_id: invitationId, application_id: applicationId, form_version: applicationRequest.formVersion, form_definition_hash: applicationRequest.formDefinitionHash, schema_version: applicationRequest.schemaVersion }, ["request_id"]));
  }
  const persisted = await store.createInvitation({ invitation, tokenHash, application, revisionRecord: applicationRevision(application, { kind: "created", values, savedAt: createdAt }), outboxEvents: [emailOutbox({ to: email, ...message, tags: { workflow: requested ? "application_link_request" : "application", message_type: requested ? "application_link_requested" : "invitation", record_id: applicationRequest?.id || applicationId } }, now), ...operations.map(operation => sheetOutbox(operation, now))], auditEvents: [audit], applicationRequest, requestEmailIndex, idempotency });
  return { applicationId, invitationId, invitationUrl, sourceEoiId: sourceEoiId || null, recipientEmail: email, deduplicated: Boolean(persisted?.deduplicated) };
}

export async function resendApplicationInvitation({ store, invitationId, createdBy, applicationUrl, clock = () => Date.now() }) {
  const current = await store.getInvitationById(invitationId);
  if (!current) throw appError(404, "INVITATION_NOT_FOUND", "The invitation was not found.");
  if (!current.tokenHash) throw appError(409, "INVITATION_NOT_ROTATABLE", "This earlier invitation cannot be resent safely. Create a new invitation instead.");
  if (current.status !== "active") throw appError(409, "INVITATION_NOT_ACTIVE", "Only active invitations can be resent.");
  const applications = await getInvitationApplications(store, current);
  const application = applications.find(record => record.id === current.applicationId) || applications[0];
  if (!applications.some(record => ["invited", "in_progress"].includes(record.status))) throw appError(409, "APPLICATION_NOT_EDITABLE", "This family has no editable application attached to the invitation.");
  const now = clock();
  const rawToken = token();
  const tokenHash = sha256(rawToken);
  const sentAt = iso(now);
  const expiresAt = null;
  const invitation = { ...current, tokenHash, expiryPolicy: "none", expiresAt, lastSentAt: sentAt, sendCount: Number(current.sendCount || 0) + 1 };
  const invitationUrl = `${applicationUrl}${applicationUrl.includes("?") ? "&" : "?"}workflow=application&invite=${encodeURIComponent(rawToken)}`;
  const firstName = current.firstName || application?.values?.app_guardian_0_first || "Parent/Guardian";
  const studentName = [application.values?.student_first, application.values?.student_last].filter(Boolean).join(" ");
  const message = applicationInvitation({ firstName, studentName, entryLevel: application.values?.entry_level || "", entryYear: application.values?.entry_year || "", invitationUrl, expiresAt: null, linked: Boolean(application.sourceEoiId) });
  const audit = createAuditEvent({ workflow: "operations", recordId: current.applicationId, type: "application.invitation_resent", at: sentAt, actorType: "staff", actorId: createdBy, details: { invitationId: current.id, sendCount: invitation.sendCount } });
  const operations = [
    sheetOperation("operations", "Application Invitations", { invitation_id: current.id, application_id: current.applicationId, application_ids_json: invitationApplicationIds(current), recipient_contact_id: current.contactId, recipient_email: current.recipientEmail, student_id: current.studentId, source_eoi_id: current.sourceEoiId || "", status: "active", created_at: current.createdAt, expires_at: invitationExpiryIso(invitation), first_sent_at: current.firstSentAt, last_sent_at: sentAt, send_count: invitation.sendCount, opened_at: current.openedAt || "", verified_at: current.verifiedAt || "", submitted_at: "", ...projectionVersion(application, "application") }, ["invitation_id"]),
    auditSheetOperation(audit),
    emailEvent({ messageType: "application_invitation_resent", workflow: "application", recordId: current.applicationId, recipientEmail: current.recipientEmail, at: sentAt })
  ];
  await store.rotateInvitation({ invitation, previousTokenHash: current.tokenHash, tokenHash, outboxEvents: [emailOutbox({ to: current.recipientEmail, ...message, tags: { workflow: "application", message_type: "invitation_resend", record_id: current.applicationId } }, now), ...operations.map(operation => sheetOutbox(operation, now))], auditEvents: [audit] });
  return { applicationId: current.applicationId, invitationId: current.id, recipientEmail: current.recipientEmail, sendCount: invitation.sendCount, expiresAt: invitationExpiryIso(invitation) };
}

export async function renewApplicationInvitationAccess({ store, applicationId, invitationId, operationId, createdBy, applicationUrl, clock = () => Date.now() }) {
  const safeApplicationId = safeText(applicationId, 200);
  const safeInvitationId = safeText(invitationId, 200);
  const safeOperationId = safeText(operationId, 200);
  if (!safeApplicationId || !safeInvitationId) throw appError(422, "INVITATION_REFERENCE_REQUIRED", "Select an application whose access needs to be renewed.");
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(safeOperationId)) throw appError(422, "OPERATION_ID_REQUIRED", "Refresh the portal and start the renewal again.");

  const now = clock();
  const operationHash = sha256(`invitation-access-renewal:${safeInvitationId}:${safeOperationId}`);
  const current = await store.getInvitationById(safeInvitationId);
  if (current?.renewalOperationHash === operationHash && activeInvitationAccess(current, now)) {
    return {
      applicationId: current.renewalApplicationId || current.applicationId,
      invitationId: current.id,
      recipientEmail: current.recipientEmail,
      sendCount: Number(current.sendCount || 1),
      expiresAt: invitationExpiryIso(current),
      deduplicated: true
    };
  }
  if (activeInvitationAccess(current, now)) throw appError(409, "INVITATION_ACCESS_ACTIVE", "This application already has an active invitation. Refresh the portal and use Resend if a replacement link is required.");

  const selectedApplication = await store.getApplication(safeApplicationId);
  if (!selectedApplication || selectedApplication.invitationId !== safeInvitationId) throw appError(404, "APPLICATION_NOT_FOUND", "The application attached to this invitation was not found.");
  if (!["invited", "in_progress"].includes(selectedApplication.status || "invited")) throw appError(409, "APPLICATION_NOT_EDITABLE", "Only an editable application can have its access renewed.");
  const recipientEmail = normalizeEmail(selectedApplication.recipientEmail);
  if (!/^\S+@\S+\.\S+$/.test(recipientEmail)) throw appError(422, "INVALID_EMAIL", "The existing application does not have a valid invitation email. Correct the record through the authorised recovery process before renewing access.");

  const relatedApplications = store.listApplicationsByInvitationId
    ? await store.listApplicationsByInvitationId(safeInvitationId)
    : current
      ? await getInvitationApplications(store, current)
      : [selectedApplication];
  const applications = relatedApplications.length ? relatedApplications : [selectedApplication];
  const applicationIds = [...new Set(applications.map(application => application.id).filter(Boolean))];
  if (!applicationIds.includes(selectedApplication.id)) applicationIds.push(selectedApplication.id);

  const rawToken = token();
  const tokenHash = sha256(rawToken);
  const sentAt = iso(now);
  const expiresAt = null;
  const firstName = current?.firstName || selectedApplication.values?.app_guardian_0_first || "Parent/Guardian";
  const lastName = current?.lastName || selectedApplication.values?.app_guardian_0_last || "";
  const studentName = [selectedApplication.values?.student_first, selectedApplication.values?.student_last].filter(Boolean).join(" ");
  const formReference = recordFormReference(selectedApplication, "application");
  const invitation = {
    ...(current || {}),
    id: safeInvitationId,
    applicationId: current?.applicationId && applicationIds.includes(current.applicationId) ? current.applicationId : selectedApplication.id,
    applicationIds,
    familyRevision: Number(current?.familyRevision || 0),
    contactId: current?.contactId || selectedApplication.contactId,
    studentId: current?.studentId || selectedApplication.studentId,
    recipientEmail,
    firstName,
    lastName,
    sourceEoiId: current?.sourceEoiId || selectedApplication.sourceEoiId || "",
    status: "active",
    createdAt: current?.createdAt || selectedApplication.createdAt || sentAt,
    expiryPolicy: "none",
    expiresAt,
    firstSentAt: current?.firstSentAt || selectedApplication.createdAt || sentAt,
    lastSentAt: sentAt,
    sendCount: Number(current?.sendCount || 0) + 1,
    tokenHash,
    renewedAt: sentAt,
    renewalApplicationId: selectedApplication.id,
    renewalOperationHash: operationHash,
    ...formReference
  };
  const invitationUrl = `${applicationUrl}${applicationUrl.includes("?") ? "&" : "?"}workflow=application&invite=${encodeURIComponent(rawToken)}`;
  const message = applicationInvitation({ firstName, studentName, entryLevel: selectedApplication.values?.entry_level || "", entryYear: selectedApplication.values?.entry_year || "", invitationUrl, expiresAt: null, linked: Boolean(selectedApplication.sourceEoiId) });
  const audit = createAuditEvent({ workflow: "operations", recordId: selectedApplication.id, type: "application.invitation_access_renewed", at: sentAt, actorType: "staff", actorId: createdBy, details: { invitationId: safeInvitationId, applicationCount: applicationIds.length, previousAccessRecord: current ? "expired_or_inactive" : "missing" } });
  const operations = [
    sheetOperation("operations", "Application Invitations", { invitation_id: safeInvitationId, application_id: invitation.applicationId, application_ids_json: applicationIds, recipient_contact_id: invitation.contactId, recipient_email: invitation.recipientEmail, student_id: invitation.studentId, source_eoi_id: invitation.sourceEoiId, status: "active", created_at: invitation.createdAt, expires_at: invitationExpiryIso(invitation), first_sent_at: invitation.firstSentAt, last_sent_at: sentAt, send_count: invitation.sendCount, opened_at: "", verified_at: "", submitted_at: "", ...projectionVersion(selectedApplication, "application") }, ["invitation_id"]),
    auditSheetOperation(audit),
    emailEvent({ messageType: "application_invitation_access_renewed", workflow: "application", recordId: selectedApplication.id, recipientEmail: invitation.recipientEmail, at: sentAt })
  ];
  try {
    await store.renewInvitationAccess({
      invitation,
      previousInvitation: current,
      tokenHash,
      expectedApplication: { id: selectedApplication.id, invitationId: selectedApplication.invitationId, status: selectedApplication.status || "invited", revision: Number(selectedApplication.revision || 0) },
      outboxEvents: [emailOutbox({ to: invitation.recipientEmail, ...message, tags: { workflow: "application", message_type: "invitation_access_renewed", record_id: selectedApplication.id } }, now), ...operations.map(operation => sheetOutbox(operation, now))],
      auditEvents: [audit]
    });
  } catch (error) {
    const raced = await store.getInvitationById(safeInvitationId);
    if (raced?.renewalOperationHash === operationHash && activeInvitationAccess(raced, now)) {
      return { applicationId: raced.renewalApplicationId || selectedApplication.id, invitationId: raced.id, recipientEmail: raced.recipientEmail, sendCount: Number(raced.sendCount || 1), expiresAt: invitationExpiryIso(raced), deduplicated: true };
    }
    throw error;
  }
  return { applicationId: selectedApplication.id, invitationId: safeInvitationId, recipientEmail: invitation.recipientEmail, sendCount: invitation.sendCount, expiresAt: invitationExpiryIso(invitation), deduplicated: false };
}

export async function queueMissingGuardianSignatureInvitations({ store, applicationId, signingPageUrl, actorId = "staff-cli", clock = () => Date.now() }) {
  const app = await store.getApplication(applicationId);
  if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
  if (app.status !== "pending_signatures") throw appError(409, "APPLICATION_NOT_PENDING_SIGNATURES", "The application is not awaiting guardian signatures.");
  if (!app.revisionHash) throw appError(409, "APPLICATION_REVISION_UNAVAILABLE", "The submitted application does not have a frozen revision hash.");
  if (!store.listSignatureTasksForApplication || !store.addSignatureTasks) throw new Error("The configured store does not support signature-task recovery.");

  const existingTasks = await store.listSignatureTasksForApplication(app.id);
  const existingGuardianIds = new Set(existingTasks.map(task => task.guardianId));
  const signedGuardianIds = new Set((app.signatures || []).map(signature => signature.guardianId));
  const recipients = additionalGuardianSignatureRecipients(app.values || {}, app.guardianCount || 1, recordFormReference(app, "application").formVersion)
    .filter(recipient => {
      const guardianId = app.guardianIds?.[recipient.index];
      const control = signerControlAt(app, recipient.index);
      return guardianId && control?.contactPermission !== false && !existingGuardianIds.has(guardianId) && !signedGuardianIds.has(guardianId);
    });
  if (!recipients.length) return { applicationId: app.id, status: app.status, queuedSignatureRequests: 0 };

  const now = clock();
  const createdAt = iso(now);
  const signatureTasks = [];
  const emailEvents = [];
  const signerControls = app.signerControls?.length
    ? app.signerControls.map(control => ({ ...control }))
    : guardianSignaturePlan(app.values || {}, app.guardianCount || 1, app.guardianIds || [], recordFormReference(app, "application").formVersion);
  for (const recipient of recipients) {
    const rawTask = token();
    const guardianId = app.guardianIds[recipient.index];
    const taskHash = sha256(rawTask);
    const generation = Number(signerControls[recipient.index]?.requestGeneration || 0) + 1;
    signatureTasks.push({ tokenHash: taskHash, applicationId: app.id, guardianId, guardianIndex: recipient.index, email: recipient.email, status: "invited", requestStatus: "pending", requestGenerated: true, requestSent: false, generation, revision: app.revision, revisionHash: app.revisionHash, createdAt: now, expiresAt: now + 14 * 86400_000, ttl: Math.floor((now + 30 * 86400_000) / 1000) });
    signerControls[recipient.index] = { ...signerControls[recipient.index], guardianId, guardianIndex: recipient.index, currentEmail: recipient.email, contactPermission: true, contactPermissionValue: CONTACT_PERMISSION_YES, signatureRequired: true, signatureStatus: "pending", taskTokenHash: taskHash, requestGenerated: true, requestSent: false, requestStatus: "pending", requestGeneration: generation, requestCreatedAt: createdAt };
    const signingUrl = `${signingPageUrl}?task=${encodeURIComponent(rawTask)}`;
    emailEvents.push(emailOutbox({ to: recipient.email, ...withOpeningNotice(signatureInvitation({ firstName: recipient.firstName, studentName: `${app.values.student_first} ${app.values.student_last}`, signingUrl }), app.formVersion), tags: { workflow: "application", message_type: "signature_invitation", record_id: app.id }, _tracking: { kind: "signature_request", applicationId: app.id, guardianId, guardianIndex: recipient.index, taskTokenHash: taskHash } }, now));
  }
  const next = { ...app, signerControls, signatureControlRevision: Number(app.signatureControlRevision || 0) + 1, requiredSignatureCount: Math.max(Number(app.requiredSignatureCount || 0), signerControls.filter(control => control.signatureRequired).length), updatedAt: createdAt };
  const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.signature_invitations_recovered", at: createdAt, actorType: "staff", actorId, stage: "guardian_signatures", details: { queuedSignatureRequests: signatureTasks.length, revision: app.revision } });
  const guardians = splitApplication(app.values, app.id, app.guardianCount || 1, app.emergencyCount || 2).guardians;
  const operations = [
    sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
    ...recipients.map(recipient => sheetOperation("application", "Guardians", guardianRow(next, guardians[recipient.index], recipient.index, "pending"), ["application_id", "guardian_id"])),
    auditSheetOperation(audit),
    ...recipients.map(recipient => emailEvent({ messageType: "signature_invitation", workflow: "application", recordId: app.id, recipientEmail: recipient.email, at: createdAt }))
  ];
  await store.addSignatureTasks({ applicationId: app.id, revisionHash: app.revisionHash, expectedControlRevision: app.signatureControlRevision || 0, application: next, signatureTasks, outboxEvents: [...emailEvents, ...operations.map(operation => sheetOutbox(operation, now))], auditEvents: [audit] });
  return { applicationId: app.id, status: app.status, queuedSignatureRequests: signatureTasks.length };
}

export function createService({ store, artifacts, drive, sheets, mailer, slack = { enabled: false }, env, clock = () => Date.now() }) {
  const emailDeliveryPolicy = createEmailDeliveryPolicy(env);
  store = guardEmailOutboxStore(store, emailDeliveryPolicy);
  mailer = guardEmailSender(mailer, emailDeliveryPolicy);
  artifacts ||= drive;
  const allowUnscannedGoogleDocuments = String(env.ALLOW_UNSCANNED_GOOGLE_DOCUMENTS || "false") === "true";
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "https://ffe.org.au").split(",").map(value => value.trim()).filter(Boolean);
  const staffEmails = new Set(String(env.STAFF_EMAILS || "info@ffe.org.au").split(",").map(normalizeEmail).filter(Boolean));
  const staffRoles = new Map([...staffEmails].map(email => [email, "admin"]));
  for (const entry of String(env.STAFF_ROLES || "").split(",").map(value => value.trim()).filter(Boolean)) {
    const [rawEmail, rawRole] = entry.split("=");
    const email = normalizeEmail(rawEmail);
    const role = ["admin", "admissions", "planning_editor", "viewer"].includes(rawRole) ? rawRole : "viewer";
    if (staffEmails.has(email)) staffRoles.set(email, role);
  }
  const otpSecret = env.OTP_HMAC_SECRET;
  const networkSecret = env.NETWORK_HMAC_SECRET;
  const signingPageUrl = env.APPLICATION_SIGNING_PAGE_URL;
  const applicationPageUrl = env.APPLICATION_PAGE_URL;
  const meetingPageUrl = env.MEETING_BOOKING_PAGE_URL || "https://ffe.org.au/pages/rosewood-enrolment-meeting-v1.html";
  const communityEnquiryNotificationEmail = normalizeEmail(env.COMMUNITY_ENQUIRY_NOTIFICATION_EMAIL || "info@ffe.org.au");
  const googleMapsBrowserApiKey = safeText(env.GOOGLE_MAPS_BROWSER_API_KEY, 500);
  if (!otpSecret || !networkSecret) throw new Error("OTP_HMAC_SECRET and NETWORK_HMAC_SECRET are required.");

  function response(statusCode, payload, origin) {
    return { statusCode, headers: { "Access-Control-Allow-Origin": allowedOrigins.includes(origin) ? origin : allowedOrigins[0], "Access-Control-Allow-Headers": "authorization,content-type,idempotency-key", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS", "Cache-Control": "no-store, max-age=0", "Content-Type": "application/json; charset=utf-8", "Pragma": "no-cache", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" }, body: JSON.stringify(payload) };
  }

  async function getEoiConfig() {
    return {
      addressAutocomplete: googleMapsBrowserApiKey
        ? { enabled: true, provider: "google_places", apiKey: googleMapsBrowserApiKey, region: "AU" }
        : { enabled: false, provider: "manual" }
    };
  }

  function networkFingerprint(event) { return hmac(networkSecret, sourceAddress(event)); }
  function nowIso() { return iso(clock()); }

  async function enqueueSheet(operation) { await store.enqueue(sheetOutbox(operation, clock())); }
  async function enqueueEmail(payload) { await store.enqueue(emailOutbox(payload, clock())); }

  async function processSesFeedback(event) {
    let received = 0;
    let recorded = 0;
    let signatureUpdates = 0;
    for (const record of event?.Records || []) {
      if (record?.EventSource !== "aws:sns" && record?.eventSource !== "aws:sns") continue;
      received += 1;
      let message;
      try { message = JSON.parse(record?.Sns?.Message || "{}"); }
      catch { continue; }
      const feedback = normalizeSesFeedback(message);
      if (!feedback) continue;
      const index = await store.getEmailMessage?.(feedback.messageId);
      const tracking = index?.tracking;
      if(feedback.messageType==='offer_family_invitation' && tracking?.kind!=='offer_family_invitation')throw new Error('Offer email delivery correlation is not available yet.');
      if (SIGNATURE_EMAIL_TYPES.has(feedback.messageType) && tracking?.kind !== "signature_request") {
        throw new Error("Signature email delivery correlation is not available yet.");
      }
      if (tracking?.kind === "signature_request") {
        const updated = await store.recordSignatureDelivery?.({
          applicationId: tracking.applicationId,
          guardianIndex: tracking.guardianIndex,
          taskTokenHash: tracking.taskTokenHash,
          deliveryStatus: feedback.deliveryStatus,
          deliveryRank: feedback.deliveryRank,
          eventType: feedback.eventType,
          at: feedback.occurredAt
        });
        if (updated) signatureUpdates += 1;
      }
      if (tracking?.kind === "case_message") {
        await store.recordCaseMessageDelivery?.({ applicationId: tracking.applicationId, messageId: tracking.messageId, deliveryStatus: feedback.deliveryStatus, deliveryRank: feedback.deliveryRank, at: feedback.occurredAt, messageIdFromProvider: feedback.messageId });
      }
      if (tracking?.kind === "family_case_message") {
        await store.recordFamilyMessageDelivery?.({ messageId: tracking.familyMessageId, recipientCopyId: tracking.recipientCopyId, deliveryStatus: feedback.deliveryStatus, deliveryRank: feedback.deliveryRank, at: feedback.occurredAt, messageIdFromProvider: feedback.messageId });
      }
      if(tracking?.kind==='offer_family_invitation')await store.recordOfferDelivery({tokenHash:tracking.taskTokenHash,status:feedback.deliveryStatus,rank:feedback.deliveryRank,at:feedback.occurredAt});
      const audit = {
        eventId: `ses-${feedback.eventId}`,
        occurredAt: feedback.occurredAt,
        workflow: feedback.workflow,
        recordId: feedback.recordId,
        type: `email.${feedback.deliveryStatus}`,
        actorType: "service",
        actorId: "amazon-ses",
        details: {
          messageType: feedback.messageType,
          providerEventType: feedback.eventType,
          sesMessageId: feedback.messageId
        },
        stage: "email_delivery",
        invitationId: "",
        schemaVersion: SCHEMA_VERSION
      };
      const operation = sheetOperation("operations", "Email Events", {
        email_event_id: `ses-${feedback.eventId}`,
        occurred_at: feedback.occurredAt,
        message_type: feedback.messageType,
        workflow: feedback.workflow,
        record_id: feedback.recordId,
        ses_message_id: feedback.messageId,
        delivery_status: feedback.deliveryStatus,
        provider_event_type: feedback.eventType,
        schema_version: SCHEMA_VERSION
      }, ["email_event_id"]);
      const inserted = await store.recordSesEvent?.({
        eventId: feedback.eventId,
        feedback,
        auditEvent: audit,
        outboxEvents: [sheetOutbox(operation, clock())]
      });
      if (inserted) {
        recorded += 1;
        if (["bounced", "complained", "rejected", "rendering_failed"].includes(feedback.deliveryStatus)) {
          console.error("Rosewood transactional email delivery failed", {
            deliveryStatus: feedback.deliveryStatus,
            messageType: feedback.messageType,
            workflow: feedback.workflow
          });
        }
      }
    }
    if (recorded) await dispatchOutbox(50);
    return { received, recorded, signatureUpdates };
  }
  async function removeArtifact(artifact, reason) {
    if (!artifact || !artifacts.deleteArtifact) return;
    try {
      await artifacts.deleteArtifact(artifact);
    } catch (error) {
      console.error("Rosewood artifact cleanup failed", { reason, code: error.code || error.name || "ERROR" });
    }
  }
  async function recordAudit(event) {
    await store.recordAudit(event);
    await enqueueSheet(auditSheetOperation(event));
  }

  async function requireSession(event, scope = "application") {
    const raw = safeText(headers(event).authorization, 1000).replace(/^Bearer\s+/i, "");
    if (!raw) throw appError(401, "SESSION_REQUIRED", "Verify your email address to continue.");
    const tokenHash = sha256(raw);
    let session = await store.getSession(tokenHash);
    const now = clock();
    if (!session || !(Array.isArray(scope) ? scope : [scope]).includes(session.scope) || session.expiresAt <= now) throw appError(401, "SESSION_EXPIRED", "Your secure session has expired. Verify your email address again.");
    scope = session.scope;
    const anchor = await validatePortalAnchor({ store, session, now });
    if (["application", "application_family", "application_status", "enrolment_offer"].includes(scope)) {
      const absoluteExpiresAt = Number(session.absoluteExpiresAt || Number(session.createdAt) + APPLICATION_SESSION_ABSOLUTE_MS);
      if (absoluteExpiresAt <= now) throw appError(401, "SESSION_EXPIRED", "Your secure session has expired. Verify your email address again.");
      if (anchor && !await store.touchSession(session.portalAnchor, { expiresAt: Math.min(now + APPLICATION_SESSION_IDLE_MS, anchor.absoluteExpiresAt), absoluteExpiresAt: anchor.absoluteExpiresAt, lastActivityAt: now, now, ttl: Math.floor((anchor.absoluteExpiresAt + 86400_000) / 1000) })) throw appError(401, "SESSION_EXPIRED", "Your secure session has expired. Verify your email address again.");
      const expiresAt = Math.min(now + APPLICATION_SESSION_IDLE_MS, absoluteExpiresAt);
      session = await store.touchSession(tokenHash, { expiresAt, absoluteExpiresAt, lastActivityAt: now, now, ttl: Math.floor((absoluteExpiresAt + 86400_000) / 1000) });
      if (!session) throw appError(401, "SESSION_EXPIRED", "Your secure session has expired. Verify your email address again.");
    } else if (scope === "staff" && session.rememberMe) {
      const expiresAt = now + 2 * 60 * 60_000;
      session = await store.touchSession(tokenHash, { expiresAt, absoluteExpiresAt: expiresAt, lastActivityAt: now, now, ttl: Math.floor((expiresAt + 60 * 60_000) / 1000) });
      if (!session) throw appError(401, "SESSION_EXPIRED", "Your secure session has expired. Verify your email address again.");
    }
    return { ...session, tokenHash };
  }

  async function logoutSession(event) {
    const raw = safeText(headers(event).authorization, 1000).replace(/^Bearer\s+/i, "");
    if (raw) {
      const session = await store.getSession(sha256(raw));
      if (session?.portalAnchor && parseBody(event, 5000).endFamilyAccess === true) await store.deleteSession(session.portalAnchor);
      await store.deleteSession(sha256(raw));
    }
    return { signedOut: true };
  }

  async function requireStaffSession(event, roles = ["admin", "admissions", "planning_editor", "viewer"]) {
    const session = await requireSession(event, "staff");
    const email = normalizeEmail(session.email);
    const role = staffRoles.get(email);
    if (!staffEmails.has(email) || !role || !roles.includes(role)) throw appError(403, "STAFF_ACCESS_DENIED", "This account is not authorised for this staff operation.");
    return { ...session, email, role };
  }

  async function requestStaffCode(event) {
    const body = parseBody(event, 20_000);
    const email = normalizeEmail(body.email);
    const fingerprint = networkFingerprint(event);
    for (const [key, limit, seconds] of [[`staff-cooldown:${sha256(email)}`, 1, 30], [`staff-email:${sha256(email)}`, 5, 1800], [`staff-network:${fingerprint}`, 10, 1800]]) {
      if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another access code.");
    }
    const challengeId = id("challenge");
    if (staffEmails.has(email)) {
      const verificationCode = code();
      await store.putChallenge({ id: challengeId, purpose: "staff_access", subjectHash: sha256(email), email, codeHmac: hmac(otpSecret, `${challengeId}:${verificationCode}`), attempts: 0, maxAttempts: 5, createdAt: clock(), expiresAt: clock() + 600_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
      const sent = await mailer.send({ to: email, ...staffOtp({ code: verificationCode }), tags: { workflow: "staff", message_type: "staff_otp", record_id: "staff_access" } });
      await enqueueSheet(sheetOperation("operations", "Email Events", { email_event_id: id("mail"), occurred_at: nowIso(), message_type: "staff_otp", workflow: "staff", record_id: "staff-access", recipient_email: email, ses_message_id: sent.messageId, delivery_status: "sent_to_ses", schema_version: SCHEMA_VERSION }, ["email_event_id"]));
    }
    return { challengeId, expiresInSeconds: 600, resendAfterSeconds: 30, message: "If this email is authorised, a staff access code has been sent." };
  }

  async function verifyStaffCode(event) {
    const body = parseBody(event, 20_000);
    const email = normalizeEmail(body.email);
    const challengeId = safeText(body.challengeId, 200);
    const challenge = await store.getChallenge(challengeId);
    if (!staffEmails.has(email) || !challenge || challenge.purpose !== "staff_access" || challenge.subjectHash !== sha256(email) || challenge.email !== email) throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code.");
    const consumed = await store.consumeChallenge(challengeId, hmac(otpSecret, `${challengeId}:${safeText(body.code, 12)}`), clock());
    if (!consumed) { await store.failChallenge(challengeId); throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code."); }
    const rawSession = token();
    const role = staffRoles.get(email);
    const rememberMe = body.rememberMe === true;
    await store.putSession({ tokenHash: sha256(rawSession), scope: "staff", email, role, rememberMe, createdAt: clock(), lastActivityAt: clock(), expiresAt: clock() + 2 * 60 * 60_000, ttl: Math.floor((clock() + 3 * 60 * 60_000) / 1000) });
    await recordAudit(createAuditEvent({ workflow: "operations", recordId: "staff-portal", type: "staff.session_started", at: nowIso(), actorType: "staff", actorId: email, details: { role, rememberMe } }));
    return { sessionToken: rawSession, expiresInSeconds: 7200, rememberMe, staff: { email, role } };
  }

  async function getStaffDashboard(event) {
    const session = await requireStaffSession(event);
    const [records, emailOutboxStates] = await Promise.all([
      store.listOperationalRecords(),
      typeof store.listEmailOutboxStates === "function" ? store.listEmailOutboxStates() : Promise.resolve([])
    ]);
    const eoiRecords = records.filter(item => item.entity === "eoi").map(item => item.data);
    const applicationRequestRecords = records.filter(item => item.entity === "application_request").map(item => item.data);
    const applicationRecords = records.filter(item => item.entity === "application").map(item => item.data);
    const invitationRecords = records.filter(item => item.entity === "invitation_index").map(item => item.data);
    const emailReceipts = records.filter(item => item.entity === "outbox_receipt" && item.data?.kind === "email").map(item => item.data);
    const invitationFeedback = records.filter(item => item.entity === "ses_event" && INVITATION_EMAIL_TYPES.has(item.data?.messageType)).map(item => item.data);
    const invitationFeedbackByRecord = latestEmailDeliveryByRecord(invitationFeedback);
    const applicationRequestDeliveryByRecord = latestEmailDeliveryByRecord([
      ...emailOutboxStates.filter(item => item.messageType === "application_link_requested"),
      ...emailReceipts.filter(receipt => receipt.payload?.tags?.message_type === "application_link_requested").map(receipt => ({
        recordId: receipt.payload?.tags?.record_id,
        deliveryStatus: receipt.result?.messageId ? "accepted_by_ses" : "unavailable",
        occurredAt: receipt.completedAt || receipt.createdAt || ""
      })),
      ...invitationFeedback.filter(item => item.messageType === "application_link_requested")
    ]);
    const invitationByApplication = new Map(invitationRecords.flatMap(invitation => invitationApplicationIds(invitation).map(applicationId => [applicationId, invitation])));
    const applicationByEoi = new Map(applicationRecords.filter(application => application.sourceEoiId).map(application => [application.sourceEoiId, application]));
    const applicationRequestByApplication = new Map(applicationRequestRecords.filter(record => record.applicationId).map(record => [record.applicationId, record]));
    const applications = applicationRecords.map(application => {
      const invitation = invitationByApplication.get(application.id) || {};
      const editable = ["invited", "in_progress"].includes(application.status || "invited");
      const accessActive = activeInvitationAccess(invitation, clock());
      const invitationAccessStatus = !editable
        ? "not_applicable"
        : accessActive
          ? "active"
          : invitation.id
            ? invitation.status === "active" && invitationExpiryMs(invitation) <= clock() ? "expired" : "inactive"
            : "missing";
      const requestRecord = applicationRequestByApplication.get(application.id);
      const invitationFeedback = invitationFeedbackByRecord.get(requestRecord?.id || application.id);
      const attention = staffApplicationAttention(application, { invitationAccessStatus, invitationDeliveryStatus: invitationFeedback?.deliveryStatus || "", now: clock() });
      const parentGuardianName = [application.values?.app_guardian_0_first, application.values?.app_guardian_0_last].filter(Boolean).join(" ")
        || [invitation.firstName, invitation.lastName].filter(Boolean).join(" ")
        || requestRecord?.parentGuardianName
        || "";
      const studentName = [application.values?.student_first, application.values?.student_last].filter(Boolean).join(" ");
      return {
        applicationId: application.id,
        invitationId: application.invitationId,
        sourceEoiId: application.sourceEoiId || null,
        invitationSource: invitation.invitationSource || application.invitationSource || (application.sourceEoiId ? "staff_eoi_linked" : "staff_direct"),
        status: application.status || "invited",
        reference: application.reference || "",
        recipientEmail: application.recipientEmail,
        parentGuardianName,
        studentName,
        recordCategory: staffRecordCategory({ studentName, parentGuardianName, recipientEmail: application.recipientEmail, recordCategory: application.recordCategory }),
        entryYear: application.values?.entry_year || "",
        entryLevel: application.values?.entry_level || "",
        planningStage: planningStage(application.status),
        attention,
        createdAt: application.createdAt,
        updatedAt: application.updatedAt || application.createdAt,
        submittedAt: application.submittedAt || "",
        currentStage: application.currentStage || (application.status === "submitted" ? "complete" : "gateway"),
        percentComplete: Math.max(0, Math.min(100, Number(application.percentComplete ?? (application.status === "submitted" ? 100 : 0)))),
        requiredSignatures: Number(application.requiredSignatureCount || 0),
        completedSignatures: Number(application.signatures?.length || 0),
        requiresStaffReview: Boolean(application.requiresStaffReview),
        lastSentAt: invitation.lastSentAt || "",
        sendCount: Number(invitation.sendCount || 0),
        expiresAt: invitation.expiresAt ? invitationExpiryIso(invitation) : "",
        invitationDeliveryStatus: invitationFeedback?.deliveryStatus || "",
        invitationAccessStatus,
        canResend: editable && accessActive,
        canRenewAccess: editable && !accessActive
      };
    }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const eois = eoiRecords.map(record => {
      const linked = applicationByEoi.get(record.id);
      return {
        eoiId: record.id,
        reference: record.reference,
        submittedAt: record.submittedAt,
        status: record.status,
        contactName: [record.values?.eoi_first, record.values?.eoi_last].filter(Boolean).join(" "),
        email: record.values?.eoi_email,
        studentName: [record.values?.eoi_student_first, record.values?.eoi_student_last].filter(Boolean).join(" "),
        entryYear: record.values?.eoi_year,
        entryLevel: record.values?.eoi_level,
        linkedApplicationId: linked?.id || null
      };
    }).sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
    const counts = applications.reduce((result, application) => ({ ...result, [application.status]: (result[application.status] || 0) + 1 }), {});
    const applicationRequests = applicationRequestRecords.map(record => {
      const delivery = applicationRequestDeliveryByRecord.get(record.id);
      return {
        requestId: record.id,
        requestedAt: record.requestedAt,
        parentGuardianName: record.parentGuardianName,
        recipientEmail: record.recipientEmail,
        status: record.status,
        requestStatus: record.outcome === "reissued" ? "requested_again" : "requested",
        outcome: record.outcome,
        invitationId: record.invitationId,
        applicationId: record.applicationId,
        emailDeliveryStatus: delivery?.deliveryStatus || "unavailable",
        emailDeliveryAt: delivery?.occurredAt || ""
      };
    }).sort((left, right) => String(right.requestedAt).localeCompare(String(left.requestedAt)));
    const generatedAt = nowIso();
    return {
      generatedAt,
      staff: { email: session.email, role: session.role },
      stats: { expressionsOfInterest: eois.length, applicationLinkRequests: applicationRequests.length, applications: applications.length, invited: counts.invited || 0, inProgress: counts.in_progress || 0, pendingSignatures: counts.pending_signatures || 0, submitted: counts.submitted || 0 },
      planningSummary: staffPlanningSummary(applications, generatedAt),
      eois,
      applicationRequests,
      applications,
      recentEmails: emailReceipts.sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt))).slice(0, 30).map(receipt => ({ occurredAt: receipt.completedAt || receipt.createdAt, messageType: receipt.payload?.tags?.message_type || "transactional_email", workflow: receipt.payload?.tags?.workflow || "application", recordId: receipt.payload?.tags?.record_id || "", recipientEmail: receipt.payload?.to || "", deliveryStatus: receipt.result?.messageId ? "sent_to_ses" : "completed" })),
      reporting: { source: "dynamodb", googleSheetsRole: "replaceable_projection" }
    };
  }

  function cohortApplicationView(application) {
    const studentName = [application.values?.student_first, application.values?.student_last].filter(Boolean).join(" ");
    const parentGuardianName = [application.values?.app_guardian_0_first, application.values?.app_guardian_0_last].filter(Boolean).join(" ");
    return {
      applicationId: application.id,
      reference: application.reference || "",
      studentName,
      parentGuardianName,
      recipientEmail: application.recipientEmail || "",
      entryYear: application.values?.entry_year || "",
      entryLevel: application.values?.entry_level || "",
      status: application.status || "invited",
      recordCategory: staffRecordCategory({ studentName, parentGuardianName, recipientEmail: application.recipientEmail, recordCategory: application.recordCategory })
    };
  }

  async function getStaffCohortPlanning(event) {
    const session = await requireStaffSession(event);
    const [prospectRecords, operationalRecords] = await Promise.all([store.listProspectRecords(), store.listOperationalRecords()]);
    const families = groupProspectRecords(prospectRecords);
    const applications = operationalRecords.filter(item => item.entity === "application").map(item => cohortApplicationView(item.data));
    return {
      generatedAt: nowIso(),
      canEdit: PROSPECT_WRITE_ROLES.includes(session.role),
      families,
      applications,
      forecast: staffCohortForecast(applications, families)
    };
  }

  async function saveStaffProspect(event) {
    const session = await requireStaffSession(event, PROSPECT_WRITE_ROLES);
    const body = parseBody(event, 40_000);
    const familyId = safeText(body.familyId, 200) || id("prospect");
    const existing = body.familyId ? await store.getProspectFamily(familyId) : null;
    if (body.familyId && !existing) throw appError(404, "PROSPECT_NOT_FOUND", "The prospective-family record was not found.");
    if (existing?.archivedAt) throw appError(409, "PROSPECT_ARCHIVED", "Archived prospective-family records cannot be edited.");
    const expectedRevision = Math.max(0, Number(body.expectedRevision) || 0);
    if (Number(existing?.revision || 0) !== expectedRevision) throw appError(409, "REVISION_CONFLICT", "This prospective-family record changed before it could be saved. Refresh and try again.");

    const contactName = safeText(body.contactName, 160);
    const email = normalizeEmail(body.email);
    const phone = safeText(body.phone, 40);
    const planningStatus = safeText(body.planningStatus, 80);
    const source = safeText(body.source, 80);
    const relationship = safeText(body.relationship, 300);
    const owner = normalizeEmail(body.owner);
    const nextFollowUp = safeText(body.nextFollowUp, 20);
    const notes = safeText(body.notes, 4000);
    if (!contactName) throw appError(422, "CONTACT_NAME_REQUIRED", "Enter the parent or guardian name.");
    if (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) throw appError(422, "INVALID_EMAIL", "Enter a valid family email address.");
    if (body.contactPermission !== true && body.contactPermission !== false) throw appError(422, "CONTACT_PERMISSION_REQUIRED", "Record whether Rosewood College may contact this family.");
    if (!PROSPECT_PLANNING_STATUSES.has(planningStatus)) throw appError(422, "INVALID_PLANNING_STATUS", "Select a valid planning status.");
    if (!PROSPECT_SOURCES.has(source)) throw appError(422, "INVALID_PROSPECT_SOURCE", "Select a valid source or relationship category.");
    if (owner && !/^\S+@\S+\.\S+$/.test(owner)) throw appError(422, "INVALID_OWNER", "Enter a valid staff owner email address.");
    if (nextFollowUp && !/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUp)) throw appError(422, "INVALID_FOLLOW_UP_DATE", "Enter a valid next follow-up date.");

    const allProspectRecords = await store.listProspectRecords();
    const duplicate = groupProspectRecords(allProspectRecords).find(record => record.id !== familyId && !record.archivedAt && record.email === email);
    if (duplicate) throw appError(409, "PROSPECT_EMAIL_EXISTS", "An active prospective-family record already uses this email address.");
    const currentChildren = existing ? (store.listProspectChildren ? await store.listProspectChildren(familyId) : allProspectRecords.filter(item => item.entity === "prospect_child" && item.data.familyId === familyId).map(item => item.data)) : [];
    const currentById = new Map(currentChildren.map(child => [child.id, child]));
    const submittedChildren = Array.isArray(body.children) ? body.children.slice(0, 8) : [];
    if (!submittedChildren.length) throw appError(422, "PROSPECT_CHILD_REQUIRED", "Add at least one prospective child.");
    const childIds = new Set();
    const savedAt = nowIso();
    const children = submittedChildren.map(input => {
      const suppliedId = safeText(input?.id, 200);
      if (suppliedId && !currentById.has(suppliedId)) throw appError(422, "INVALID_PROSPECT_CHILD", "A prospective child identifier was not recognised.");
      const childId = suppliedId || id("prospect-child");
      if (childIds.has(childId)) throw appError(422, "DUPLICATE_PROSPECT_CHILD", "Each prospective child may appear only once.");
      childIds.add(childId);
      const current = currentById.get(childId);
      const name = safeText(input?.name, 160);
      const entryYear = safeText(input?.entryYear, 20);
      const entryLevel = safeText(input?.entryLevel, 80);
      if (!entryYearAllowed(entryYear, 2099) && !(current && entryYear === current.entryYear && entryLevel === current.entryLevel)) {
        throw appError(422, "INVALID_ENTRY_YEAR", "Select an intended entry year from 2028 to 2099. Keep earlier records at their recorded year and level.");
      }
      if (!PROSPECT_ENTRY_LEVELS.has(entryLevel)) throw appError(422, "INVALID_ENTRY_LEVEL", "Select a valid intended entry level for each child.");
      return { id: childId, familyId, name, entryYear, entryLevel, linkedApplicationId: current?.linkedApplicationId || "", linkedAt: current?.linkedAt || "", linkedBy: current?.linkedBy || "", createdAt: current?.createdAt || savedAt, updatedAt: savedAt, revision: Number(current?.revision || 0) + 1 };
    });
    const removedChildren = currentChildren.filter(child => !childIds.has(child.id));
    if (removedChildren.some(child => child.linkedApplicationId)) throw appError(409, "LINKED_CHILD_CANNOT_BE_REMOVED", "Unlink the application before removing this prospective child.");

    const family = {
      id: familyId,
      contactName,
      email,
      phone,
      contactPermission: body.contactPermission,
      planningStatus,
      source,
      relationship,
      owner,
      nextFollowUp,
      notes,
      createdAt: existing?.createdAt || savedAt,
      createdBy: existing?.createdBy || session.email,
      updatedAt: savedAt,
      updatedBy: session.email,
      revision: expectedRevision + 1,
      archivedAt: "",
      archivedBy: ""
    };
    const audit = createAuditEvent({ workflow: "cohort_planning", recordId: familyId, type: existing ? "prospect.family_updated" : "prospect.family_created", at: savedAt, actorType: "staff", actorId: session.email, details: { planningStatus, contactPermission: body.contactPermission, childCount: children.length, revision: family.revision } });
    await store.saveProspectFamily({ family, children, removedChildIds: removedChildren.map(child => child.id), expectedRevision, emailHash: sha256(email), previousEmailHash: existing?.email ? sha256(existing.email) : "", auditEvents: [audit] });
    return { family: { ...family, children } };
  }

  async function archiveStaffProspect(event) {
    const session = await requireStaffSession(event, PROSPECT_WRITE_ROLES);
    const body = parseBody(event, 20_000);
    if (safeText(body.confirmation, 100) !== "Archive prospective family") throw appError(422, "CONFIRMATION_REQUIRED", "Confirm that this prospective-family record should be archived.");
    const familyId = safeText(body.familyId, 200);
    const current = await store.getProspectFamily(familyId);
    if (!current) throw appError(404, "PROSPECT_NOT_FOUND", "The prospective-family record was not found.");
    if (current.archivedAt) return { family: current };
    const expectedRevision = Math.max(0, Number(body.expectedRevision) || 0);
    if (Number(current.revision || 0) !== expectedRevision) throw appError(409, "REVISION_CONFLICT", "This prospective-family record changed before it could be archived. Refresh and try again.");
    const archivedAt = nowIso();
    const family = { ...current, archivedAt, archivedBy: session.email, updatedAt: archivedAt, updatedBy: session.email, revision: expectedRevision + 1 };
    const audit = createAuditEvent({ workflow: "cohort_planning", recordId: familyId, type: "prospect.family_archived", at: archivedAt, actorType: "staff", actorId: session.email, details: { revision: family.revision } });
    await store.archiveProspectFamily({ family, expectedRevision, emailHash: current.email ? sha256(current.email) : "", auditEvents: [audit] });
    return { family };
  }

  async function linkStaffProspectApplication(event) {
    const session = await requireStaffSession(event, PROSPECT_WRITE_ROLES);
    const body = parseBody(event, 20_000);
    if (safeText(body.confirmation, 100) !== "Confirm application link") throw appError(422, "CONFIRMATION_REQUIRED", "Confirm this deliberate application link.");
    const familyId = safeText(body.familyId, 200);
    const childId = safeText(body.childId, 200);
    const applicationId = safeText(body.applicationId, 200);
    const [family, child, application] = await Promise.all([
      store.getProspectFamily(familyId),
      store.getProspectChild(familyId, childId),
      applicationId ? store.getApplication(applicationId) : Promise.resolve(null)
    ]);
    if (!family || !child) throw appError(404, "PROSPECT_NOT_FOUND", "The prospective family or child was not found.");
    if (family.archivedAt) throw appError(409, "PROSPECT_ARCHIVED", "Archived prospective-family records cannot be linked.");
    if (applicationId && !application) throw appError(404, "APPLICATION_NOT_FOUND", "The selected application was not found.");
    if (application && cohortApplicationView(application).recordCategory !== "family") throw appError(422, "TEST_APPLICATION_NOT_LINKABLE", "Test applications cannot be linked to cohort planning.");
    const expectedChildRevision = Math.max(0, Number(body.expectedChildRevision) || 0);
    if (Number(child.revision || 0) !== expectedChildRevision) throw appError(409, "REVISION_CONFLICT", "This prospective child changed before the application could be linked.");
    if ((child.linkedApplicationId || "") === applicationId) return { child };
    if (applicationId) {
      const claimed = await store.getProspectApplicationLink(applicationId);
      if (claimed && (claimed.familyId !== familyId || claimed.childId !== childId)) throw appError(409, "APPLICATION_ALREADY_LINKED", "This application is already linked to another prospective child.");
    }
    const linkedAt = nowIso();
    const next = { ...child, linkedApplicationId: applicationId, linkedAt: applicationId ? linkedAt : "", linkedBy: applicationId ? session.email : "", updatedAt: linkedAt, revision: expectedChildRevision + 1 };
    const audit = createAuditEvent({ workflow: "cohort_planning", recordId: familyId, type: applicationId ? "prospect.application_linked" : "prospect.application_unlinked", at: linkedAt, actorType: "staff", actorId: session.email, details: { childId, applicationId: applicationId || child.linkedApplicationId, previousApplicationId: child.linkedApplicationId || "", childRevision: next.revision } });
    await store.linkProspectApplication({ familyId, child: next, previousApplicationId: child.linkedApplicationId || "", applicationId, expectedChildRevision, auditEvents: [audit] });
    return { child: next };
  }

  async function getStaffApplicationDetail(event) {
    const session = await requireStaffSession(event);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const [revisions, signatureTasks, caseReview] = await Promise.all([
      store.listApplicationRevisions ? store.listApplicationRevisions(app.id, 100) : [],
      store.listSignatureTasksForApplication ? store.listSignatureTasksForApplication(app.id) : [],
      store.getCaseReview ? store.getCaseReview(app.id) : null
    ]);
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "staff.application_viewed", at: nowIso(), actorType: "staff", actorId: session.email, details: { role: session.role } }));
    const formReference = recordFormReference(app, "application");
    return {
      application: {
        applicationId: app.id,
        invitationId: app.invitationId,
        sourceEoiId: app.sourceEoiId || null,
        status: app.status,
        reference: app.reference || "",
        recipientEmail: app.recipientEmail,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
        submittedAt: app.submittedAt || "",
        completedAt: app.completedAt || "",
        revision: app.revision,
        guardianCount: app.guardianCount || 1,
        emergencyCount: app.emergencyCount || 2,
        requiredSignatureCount: app.requiredSignatureCount || 0,
        completedSignatureCount: app.signatures?.length || 0,
        requiresStaffReview: Boolean(app.requiresStaffReview),
        oneSignatureExplanation: app.oneSignatureExplanation || app.values?.application_one_signature_reason || "",
        signatureControlRevision: app.signatureControlRevision || 0,
        ...formReference,
        review: buildApplicationReview(app),
        values: app.values || {},
        documents: Object.values(app.documents || {}).flat().map(document => ({
          documentId: document.id || document.documentId,
          category: document.category,
          fileName: document.fileName,
          mimeType: document.mimeType,
          size: document.size,
          uploadedAt: document.uploadedAt,
          malwareScanStatus: document.malwareScanStatus,
          storageProvider: document.storageProvider || "legacy"
        })),
        signatures: (app.signatures || []).map(signature => ({ guardianId: signature.guardianId, signerName: signature.signerName, signerEmail: signature.signerEmail, signedAt: signature.signedAt, revision: signature.revision })),
        signerControls: (app.signerControls || []).map(control => {
          const task = signatureTasks.find(item => item.guardianId === control.guardianId && item.tokenHash === control.taskTokenHash) || signatureTasks.filter(item => item.guardianId === control.guardianId).sort((a, b) => Number(b.generation || 0) - Number(a.generation || 0))[0];
          return { guardianId: control.guardianId, guardianIndex: control.guardianIndex, name: control.name, contactPermission: contactPermissionLabel(control.contactPermission), contactPermissionChangedAt: control.contactPermissionChangedAt || "", contactPermissionChangedBy: control.contactPermissionChangedBy || "", currentEmail: control.currentEmail, previousEmails: control.previousEmails || [], emailCorrectedAt: control.emailCorrectedAt || "", emailCorrectionRequestedBy: control.emailCorrectionRequestedBy || "", signatureRequired: Boolean(control.signatureRequired), requestGenerated: Boolean(control.requestGenerated), requestSent: Boolean(control.requestSent), requestStatus: signatureRequestLabel(control), requestSentAt: control.requestSentAt || "", deliveryStatus: control.deliveryStatus || (control.requestSent ? "accepted_by_ses" : "not_sent"), deliveryAt: control.deliveryAt || control.requestSentAt || "", openedAt: control.openedAt || "", emailVerifiedAt: control.emailVerifiedAt || "", signatureStatus: control.signatureStatus === "complete" ? "Complete" : control.signatureStatus, completedAt: control.completedAt || "", signedDocumentRevision: control.signedDocumentRevision || "", previousLinkRevokedAt: control.previousLinkRevokedAt || "", activeTaskStatus: task?.status || "not_generated", activeTaskGeneration: task?.generation || control.requestGeneration || 0 };
        }),
        revisions: revisions.map(revision => ({ revisionKey: revision.revisionKey, revision: revision.revision, kind: revision.kind, status: revision.status, stage: revision.stage, savedAt: revision.savedAt, saveMode: revision.saveMode, changedFields: revision.changedFields || [], formVersion: revision.formVersion, formDefinitionHash: revision.formDefinitionHash, schemaVersion: revision.schemaVersion })),
        caseReview: caseReview || { status: "not_started", checklist: {}, note: "", version: 0 }
      }
    };
  }

  async function createStaffDocumentPreview(event) {
    const session = await requireStaffSession(event);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    const documentId = safeText(body.documentId, 300);
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const document = Object.values(app.documents || {}).flat().find(item => (item.id || item.documentId) === documentId);
    if (!document) throw appError(404, "DOCUMENT_NOT_FOUND", "The document was not found in this application.");
    if (!drive?.readApplicationDocument || !artifacts?.createStaffPreview) throw appError(503, "DOCUMENT_PREVIEW_UNAVAILABLE", "Document preview is temporarily unavailable.");

    const source = await drive.readApplicationDocument({
      applicationId: app.id,
      category: document.category,
      documentId,
      expectedMimeType: document.mimeType,
      expectedSize: document.size,
      expectedFileName: document.fileName
    });
    const preview = await artifacts.createStaffPreview({ applicationId: app.id, documentId, ...source });
    await recordAudit(createAuditEvent({
      workflow: "application",
      recordId: app.id,
      invitationId: app.invitationId,
      type: "staff.document_previewed",
      at: nowIso(),
      actorType: "staff",
      actorId: session.email,
      details: { role: session.role, category: document.category, mimeType: source.mimeType, size: source.size }
    }));
    return { fileName: source.fileName, mimeType: source.mimeType, size: source.size, previewUrl: preview.previewUrl, downloadUrl: preview.downloadUrl, expiresAt: preview.expiresAt };
  }

  function permittedCaseRecipients(app) {
    const recipients = new Map();
    const primaryEmail = normalizeEmail(app.recipientEmail);
    if (primaryEmail) recipients.set(primaryEmail, { email: primaryEmail, name: [app.values?.app_guardian_0_first, app.values?.app_guardian_0_last].filter(Boolean).join(" ") || "Parent/Guardian", kind: "submitting_applicant" });
    for (const control of app.signerControls || []) {
      const email = normalizeEmail(control.currentEmail);
      if (email && control.contactPermission === true) recipients.set(email, { email, name: control.name || "Parent/Guardian", kind: "permitted_guardian" });
    }
    return recipients;
  }

  function caseMessageView(message) {
    return { id: message.id, purpose: message.purpose, subject: message.subject, body: message.body, recipientEmail: message.recipientEmail, recipientName: message.recipientName || "", status: message.status, createdAt: message.createdAt, updatedAt: message.updatedAt, sentAt: message.sentAt || "", deliveryStatus: message.deliveryStatus || (message.status === "sent" ? "queued" : "not_sent"), createdBy: message.createdBy, sentBy: message.sentBy || "" };
  }

  function familyApplicationView(app) {
    const studentFirstName = safeText(app.values?.student_first, 120);
    const studentLastName = safeText(app.values?.student_last, 120);
    return {
      applicationId: app.id,
      reference: app.reference || "",
      studentFirstName,
      studentName: [studentFirstName, studentLastName].filter(Boolean).join(" ") || "Student name not yet provided",
      entryYear: safeText(app.values?.entry_year, 20),
      entryLevel: safeText(app.values?.entry_level, 80),
      status: app.status,
      eligibleForReviewUpdate: FAMILY_COMMUNICATION_STATUSES.has(app.status),
      createdAt: app.createdAt || "",
      updatedAt: app.updatedAt || "",
      recipients: [...permittedCaseRecipients(app).values()].map(recipient => ({ ...recipient, maskedEmail: maskEmail(recipient.email) }))
    };
  }

  function familyRecipientIntersection(applications) {
    if (!applications.length) return { recipients: [], excludedCount: 0 };
    const maps = applications.map(permittedCaseRecipients);
    const allEmails = new Set(maps.flatMap(map => [...map.keys()]));
    const recipients = [...maps[0].entries()]
      .filter(([email]) => maps.every(map => map.has(email)))
      .map(([email, recipient]) => {
        const names = maps.map(map => map.get(email)?.name).filter(name => name && name !== "Parent/Guardian");
        return { ...recipient, email, name: names[0] || recipient.name || "Parent/Guardian", maskedEmail: maskEmail(email) };
      })
      .sort((left, right) => left.email.localeCompare(right.email));
    return { recipients, excludedCount: Math.max(0, allEmails.size - recipients.length) };
  }

  async function familyMessageViews(invitationId) {
    if (!store.listFamilyMessagesByInvitation) return [];
    const indexes = await store.listFamilyMessagesByInvitation(invitationId, 100);
    return Promise.all(indexes.map(async index => {
      const [message, copies] = await Promise.all([
        store.getFamilyMessage(index.messageId),
        store.listFamilyMessageRecipients(index.messageId)
      ]);
      if (!message) return null;
      return {
        id: message.id,
        templateId: message.templateId,
        templateRevision: message.templateRevision,
        variant: message.variant,
        subject: message.subject,
        status: message.status,
        applicationIds: message.applicationIds,
        applications: message.applications,
        reviewedAt: message.reviewedAt,
        reviewedBy: message.reviewedBy,
        sentAt: message.sentAt || "",
        sentBy: message.sentBy || "",
        recipients: copies.map(copy => ({ id: copy.id, name: copy.recipientName, maskedEmail: maskEmail(copy.recipientEmail), status: copy.status, deliveryStatus: copy.deliveryStatus || (copy.status === "sent" ? "queued" : "not_sent"), deliveryAt: copy.deliveryAt || "" }))
      };
    })).then(messages => messages.filter(Boolean));
  }

  async function getStaffCommunicationContext(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const familyApplications = store.listApplicationsByInvitationId ? await store.listApplicationsByInvitationId(app.invitationId) : [app];
    const communications = store.listCaseMessages ? await store.listCaseMessages(app.id, 200) : [];
    const familyCommunications = await familyMessageViews(app.invitationId);
    const offerFamilies = env.ENROLMENT_OFFERS_ENABLED === "true" && store.listOfferFamilies ? (await store.listOfferFamilies()).filter(f => f.invitationId === app.invitationId) : [];
    const recipients = [...permittedCaseRecipients(app).values()].map(recipient => ({ ...recipient, maskedEmail: maskEmail(recipient.email) }));
    const selectableFamilyApplications = familyApplications.filter(item => FAMILY_COMMUNICATION_STATUSES.has(item.status));
    const familyRecipients = familyRecipientIntersection(selectableFamilyApplications);
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "staff.communications_viewed", at: nowIso(), actorType: "staff", actorId: session.email, details: { messageCount: communications.length, familyMessageCount: familyCommunications.length } }));
    return {
      application: {
        applicationId: app.id,
        reference: app.reference || "",
        studentName: [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" ") || "Student name not yet provided",
        parentGuardianName: [app.values?.app_guardian_0_first, app.values?.app_guardian_0_last].filter(Boolean).join(" ") || "Parent/guardian",
        status: app.status,
        recipients,
        communications: communications.map(caseMessageView)
      },
      family: {
        invitationId: app.invitationId,
        applications: familyApplications.map(familyApplicationView).sort((left, right) => left.studentName.localeCompare(right.studentName)),
        recommendedApplicationIds: selectableFamilyApplications.map(item => item.id),
        recipients: familyRecipients.recipients,
        excludedRecipientCount: familyRecipients.excludedCount,
        template: FAMILY_COMMUNICATION_TEMPLATE,
        communications: familyCommunications,
        offers: offerFamilies.map(f => ({createdAt:f.createdAt,childCount:f.offerIds.length}))
      }
    };
  }

  async function loadFamilyCommunicationSelection(body) {
    const applicationIds = [...new Set((Array.isArray(body.applicationIds) ? body.applicationIds : []).map(value => safeText(value, 200)).filter(Boolean))];
    if (!applicationIds.length || applicationIds.length > MAX_FAMILY_APPLICATIONS) throw appError(422, "FAMILY_APPLICATION_SELECTION_REQUIRED", `Select between one and ${MAX_FAMILY_APPLICATIONS} applications.`);
    const applications = await Promise.all(applicationIds.map(applicationId => store.getApplication(applicationId)));
    if (applications.some(application => !application)) throw appError(404, "APPLICATION_NOT_FOUND", "One of the selected applications was not found.");
    const invitationId = applications[0].invitationId;
    if (!invitationId || applications.some(application => application.invitationId !== invitationId)) throw appError(409, "FAMILY_GROUP_MISMATCH", "Selected applications must belong to the same verified family invitation.");
    if (applications.some(application => !FAMILY_COMMUNICATION_STATUSES.has(application.status))) throw appError(409, "APPLICATION_NOT_READY_FOR_REVIEW_UPDATE", "This template can be sent only after every selected application has been submitted for staff review.");
    const applicationViews = applications.map(familyApplicationView).sort((left, right) => {
      const yearOrder = Number(left.entryYear) - Number(right.entryYear);
      return yearOrder || left.studentName.localeCompare(right.studentName) || left.applicationId.localeCompare(right.applicationId);
    });
    if (applicationViews.some(application => !application.studentFirstName)) throw appError(422, "STUDENT_NAME_REQUIRED", "Every selected application must include the student's first name before this template can be prepared.");
    const newIntake = applications.some(app => formReleaseAtLeast(app.formVersion, 40));
    const variantResult = familyCommunicationVariant(applicationViews, newIntake);
    if (variantResult.error) throw appError(422, "FAMILY_TEMPLATE_UNAVAILABLE", variantResult.error);
    const recipientResult = familyRecipientIntersection(applications);
    const requestedEmails = [...new Set((Array.isArray(body.recipientEmails) ? body.recipientEmails : []).map(normalizeEmail).filter(Boolean))];
    const permittedByEmail = new Map(recipientResult.recipients.map(recipient => [recipient.email, recipient]));
    const selectedEmails = requestedEmails.length ? requestedEmails : [...permittedByEmail.keys()];
    if (!selectedEmails.length) throw appError(422, "FAMILY_RECIPIENT_REQUIRED", "Select at least one contact-permitted family recipient.");
    if (selectedEmails.some(email => !permittedByEmail.has(email))) throw appError(403, "RECIPIENT_NOT_PERMITTED", "A selected recipient is not contact-permitted across every included application.");
    const recipients = selectedEmails.map(email => permittedByEmail.get(email)).sort((left, right) => left.email.localeCompare(right.email));
    return { invitationId, applications, applicationViews, recipients, newIntake, variant: variantResult.variant, excludedRecipientCount: recipientResult.excludedCount };
  }

  function buildFamilyCommunicationPreview(selection) {
    const { newIntake } = selection;
    const template = newIntake ? INTAKE_COMMUNICATION_TEMPLATE : FAMILY_COMMUNICATION_TEMPLATE;
    const copies = selection.recipients.map(recipient => ({
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      recipientKind: recipient.kind,
      ...renderFamilyCommunication({ applications: selection.applicationViews, recipient, newIntake })
    }));
    const contentHash = familyCommunicationContentHash({
      templateId: template.id,
      templateRevision: template.revision,
      invitationId: selection.invitationId,
      applications: selection.applicationViews.map(application => ({ applicationId: application.applicationId, studentFirstName: application.studentFirstName, entryYear: application.entryYear, entryLevel: application.entryLevel })),
      copies: copies.map(copy => ({ recipientEmail: copy.recipientEmail, recipientName: copy.recipientName, subject: copy.subject, text: copy.text, html: copy.html }))
    });
    return { template, variant: selection.variant, contentHash, applications: selection.applicationViews, recipients: selection.recipients, copies };
  }

  async function previewStaffFamilyMessage(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 80_000);
    if (safeText(body.templateId, 120) !== FAMILY_COMMUNICATION_TEMPLATE.id) throw appError(422, "UNKNOWN_FAMILY_TEMPLATE", "Select a supported family email template.");
    const selection = await loadFamilyCommunicationSelection(body);
    const preview = buildFamilyCommunicationPreview(selection);
    await recordAudit(createAuditEvent({ workflow: "family_communications", recordId: selection.invitationId, invitationId: selection.invitationId, type: "staff.family_email_previewed", at: nowIso(), actorType: "staff", actorId: session.email, details: { templateId: preview.template.id, templateRevision: preview.template.revision, variant: preview.variant, applicationCount: preview.applications.length, recipientCount: preview.recipients.length } }));
    return { preview: { ...preview, recipients: preview.recipients.map(recipient => ({ ...recipient, maskedEmail: maskEmail(recipient.email) })) } };
  }

  async function reviewStaffFamilyMessage(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 80_000);
    if (body.confirmation !== "Mark reviewed") throw appError(422, "REVIEW_CONFIRMATION_REQUIRED", "Confirm that every recipient copy has been reviewed.");
    if (safeText(body.templateId, 120) !== FAMILY_COMMUNICATION_TEMPLATE.id) throw appError(422, "UNKNOWN_FAMILY_TEMPLATE", "Select a supported family email template.");
    const selection = await loadFamilyCommunicationSelection(body);
    const preview = buildFamilyCommunicationPreview(selection);
    if (!body.contentHash || body.contentHash !== preview.contentHash) throw appError(409, "FAMILY_EMAIL_PREVIEW_CHANGED", "The family email changed after it was previewed. Preview every recipient copy again.");
    const messageId = id("family-message");
    const reviewedAt = nowIso();
    const recipientCopies = preview.copies.map(copy => ({ id: id("recipient-copy"), familyMessageId: messageId, recipientEmail: copy.recipientEmail, recipientName: copy.recipientName, recipientKind: copy.recipientKind, subject: copy.subject, text: copy.text, html: copy.html, contentHash: familyCommunicationContentHash({ subject: copy.subject, text: copy.text, html: copy.html, recipientEmail: copy.recipientEmail }), status: "reviewed", deliveryStatus: "not_sent", reviewedAt }));
    const applications = preview.applications.map(application => ({ applicationId: application.applicationId, reference: application.reference, studentName: application.studentName, entryYear: application.entryYear, entryLevel: application.entryLevel }));
    const message = { id: messageId, invitationId: selection.invitationId, applicationIds: applications.map(application => application.applicationId), applications, templateId: preview.template.id, templateRevision: preview.template.revision, variant: preview.variant, subject: preview.copies[0].subject, contentHash: preview.contentHash, status: "reviewed", version: 1, recipientCount: recipientCopies.length, reviewedAt, reviewedBy: session.email, createdAt: reviewedAt, updatedAt: reviewedAt };
    const index = { messageId, invitationId: message.invitationId, applicationIds: message.applicationIds, subject: message.subject, templateId: message.templateId, status: message.status, updatedAt: reviewedAt };
    const applicationLinks = message.applicationIds.map(applicationId => ({ messageId, invitationId: message.invitationId, applicationId, subject: message.subject, templateId: message.templateId, status: message.status, updatedAt: reviewedAt }));
    const audits = [
      createAuditEvent({ workflow: "family_communications", recordId: messageId, invitationId: message.invitationId, type: "staff.family_email_reviewed", at: reviewedAt, actorType: "staff", actorId: session.email, details: { templateId: message.templateId, templateRevision: message.templateRevision, variant: message.variant, applicationCount: message.applicationIds.length, recipientCount: recipientCopies.length } }),
      ...message.applicationIds.map(applicationId => createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: message.invitationId, type: "staff.family_email_linked", at: reviewedAt, actorType: "staff", actorId: session.email, details: { familyMessageId: messageId, status: "reviewed" } }))
    ];
    await store.saveFamilyMessageReview({ message, recipientCopies, invitationIndex: index, applicationLinks, auditEvents: audits });
    return { message: { id: message.id, status: message.status, version: message.version, subject: message.subject, contentHash: message.contentHash, applicationIds: message.applicationIds, recipients: recipientCopies.map(copy => ({ id: copy.id, name: copy.recipientName, maskedEmail: maskEmail(copy.recipientEmail), status: copy.status })) } };
  }

  async function sendStaffFamilyMessage(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 30_000);
    if (body.confirmation !== "Send reviewed family email") throw appError(422, "SEND_CONFIRMATION_REQUIRED", "Confirm that the reviewed family email should be sent.");
    const messageId = safeText(body.messageId, 200);
    const operationId = safeText(body.operationId, 200);
    if (operationId.length < 16) throw appError(422, "OPERATION_ID_REQUIRED", "A valid send operation identifier is required.");
    const [current, currentCopies] = await Promise.all([store.getFamilyMessage(messageId), store.listFamilyMessageRecipients(messageId)]);
    if (!current) throw appError(404, "FAMILY_MESSAGE_NOT_FOUND", "The reviewed family email was not found.");
    if (current.status === "sent" && current.sendOperationId === operationId) return { message: { id: current.id, status: current.status, sentAt: current.sentAt, deduplicated: true } };
    if (current.status !== "reviewed") throw appError(409, "FAMILY_MESSAGE_NOT_REVIEWED", "This family email is not in a reviewed state.");
    const selection = await loadFamilyCommunicationSelection({ applicationIds: current.applicationIds, recipientEmails: currentCopies.map(copy => copy.recipientEmail) });
    const preview = buildFamilyCommunicationPreview(selection);
    if (preview.contentHash !== current.contentHash || currentCopies.length !== preview.copies.length) throw appError(409, "FAMILY_EMAIL_CONTEXT_CHANGED", "The family applications or contact permissions changed after review. Prepare and review a new copy.");
    const copyByEmail = new Map(currentCopies.map(copy => [copy.recipientEmail, copy]));
    if (preview.copies.some(copy => {
      const stored = copyByEmail.get(copy.recipientEmail);
      return !stored || stored.contentHash !== familyCommunicationContentHash({ subject: copy.subject, text: copy.text, html: copy.html, recipientEmail: copy.recipientEmail });
    })) throw appError(409, "FAMILY_EMAIL_CONTEXT_CHANGED", "The exact recipient copy changed after review. Prepare and review a new copy.");
    const sentAt = nowIso();
    const message = { ...current, status: "sent", version: Number(current.version || 1) + 1, sentAt, sentBy: session.email, sendOperationId: operationId, updatedAt: sentAt };
    const recipientCopies = currentCopies.map(copy => ({ ...copy, status: "sent", deliveryStatus: "queued", sentAt, sentBy: session.email }));
    const invitationIndex = { messageId, invitationId: message.invitationId, applicationIds: message.applicationIds, subject: message.subject, templateId: message.templateId, status: message.status, updatedAt: sentAt };
    const applicationLinks = message.applicationIds.map(applicationId => ({ messageId, invitationId: message.invitationId, applicationId, subject: message.subject, templateId: message.templateId, status: message.status, updatedAt: sentAt }));
    const outboxEvents = recipientCopies.map(copy => emailOutbox({
      to: copy.recipientEmail,
      subject: copy.subject,
      text: copy.text,
      html: copy.html,
      tags: { workflow: "family_communications", message_type: "family_application_review_update", record_id: message.id, family_message_id: message.id, recipient_copy_id: copy.id },
      _tracking: { kind: "family_case_message", familyMessageId: message.id, recipientCopyId: copy.id }
    }, clock()));
    const audits = [
      createAuditEvent({ workflow: "family_communications", recordId: message.id, invitationId: message.invitationId, type: "staff.family_email_queued", at: sentAt, actorType: "staff", actorId: session.email, details: { operationId, templateId: message.templateId, applicationCount: message.applicationIds.length, recipientCount: recipientCopies.length } }),
      ...message.applicationIds.map(applicationId => createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: message.invitationId, type: "staff.family_email_queued", at: sentAt, actorType: "staff", actorId: session.email, details: { familyMessageId: message.id, recipientCount: recipientCopies.length } }))
    ];
    try {
      await store.sendFamilyMessage({ message, expectedVersion: current.version, recipientCopies, invitationIndex, applicationLinks, outboxEvents, auditEvents: audits });
    } catch (error) {
      const committed = await store.getFamilyMessage(messageId);
      if (committed?.status === "sent" && committed.sendOperationId === operationId) return { message: { id: committed.id, status: committed.status, sentAt: committed.sentAt, deduplicated: true } };
      throw error;
    }
    await dispatchOutbox(20);
    return { message: { id: message.id, status: message.status, sentAt: message.sentAt, deduplicated: false } };
  }

  async function saveStaffCaseReview(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 30_000);
    const applicationId = safeText(body.applicationId, 200);
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const status = safeText(body.status, 80);
    if (!CASE_REVIEW_STATUSES.has(status)) throw appError(422, "INVALID_REVIEW_STATUS", "Select a valid review status.");
    const checklist = Object.fromEntries(Object.entries(body.checklist || {}).filter(([key]) => /^[a-z][a-z0-9_]{0,60}$/.test(key)).slice(0, 30).map(([key, value]) => [key, value === true]));
    const note = safeText(body.note, 4000);
    const expectedVersion = Math.max(0, Number(body.expectedVersion) || 0);
    const savedAt = nowIso();
    const review = { applicationId, status, checklist, note, version: expectedVersion + 1, updatedAt: savedAt, updatedBy: session.email };
    const audit = createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: app.invitationId, type: "staff.case_review_saved", at: savedAt, actorType: "staff", actorId: session.email, details: { status, checklist } });
    await store.saveCaseReview({ applicationId, review, expectedVersion, auditEvents: [audit] });
    return { review };
  }

  async function saveStaffCaseMessageDraft(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 40_000);
    const applicationId = safeText(body.applicationId, 200);
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const recipientEmail = normalizeEmail(body.recipientEmail);
    const recipient = permittedCaseRecipients(app).get(recipientEmail);
    if (!recipient) throw appError(403, "RECIPIENT_NOT_PERMITTED", "This person is not authorised to receive application correspondence.");
    const purpose = safeText(body.purpose, 80);
    const subject = safeText(body.subject, 180);
    const messageBody = safeText(body.body, 20_000);
    if (!CASE_MESSAGE_PURPOSES.has(purpose) || !subject || !messageBody) throw appError(422, "MESSAGE_INCOMPLETE", "Choose a purpose and complete the subject and message.");
    const messageId = safeText(body.messageId, 200) || id("case-message");
    const existing = body.messageId ? await store.getCaseMessage(applicationId, messageId) : null;
    if (body.messageId && (!existing || existing.status !== "draft")) throw appError(409, "DRAFT_UNAVAILABLE", "This draft is no longer available to edit.");
    const updatedAt = nowIso();
    const message = { ...(existing || {}), id: messageId, applicationId, purpose, subject, body: messageBody, recipientEmail, recipientName: recipient.name, recipientKind: recipient.kind, status: "draft", createdAt: existing?.createdAt || updatedAt, createdBy: existing?.createdBy || session.email, updatedAt, updatedBy: session.email };
    const audit = createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: app.invitationId, type: existing ? "staff.case_email_draft_updated" : "staff.case_email_draft_created", at: updatedAt, actorType: "staff", actorId: session.email, details: { messageId, purpose } });
    await store.saveCaseMessage({ applicationId, message, expectedStatus: existing ? "draft" : "", auditEvents: [audit] });
    return { message };
  }

  async function testStaffCaseMessage(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 40_000);
    const subject = safeText(body.subject, 180);
    const messageBody = safeText(body.body, 20_000);
    if (!subject || !messageBody) throw appError(422, "MESSAGE_INCOMPLETE", "Complete the subject and message before sending a test.");
    await mailer.send({ to: session.email, ...staffCaseEmail({ subject: `[TEST] ${subject}`, body: messageBody }), tags: { workflow: "application_case", message_type: "staff_case_email_test", record_id: safeText(body.applicationId, 200) } });
    await recordAudit(createAuditEvent({ workflow: "application", recordId: safeText(body.applicationId, 200), type: "staff.case_email_test_sent", at: nowIso(), actorType: "staff", actorId: session.email, details: {} }));
    return { sentTo: session.email };
  }

  async function sendStaffCaseMessage(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    if (body.confirmation !== "Send reviewed email") throw appError(422, "SEND_CONFIRMATION_REQUIRED", "Confirm that the email has been reviewed before sending.");
    const applicationId = safeText(body.applicationId, 200);
    const messageId = safeText(body.messageId, 200);
    const [app, draft] = await Promise.all([store.getApplication(applicationId), store.getCaseMessage(applicationId, messageId)]);
    if (!app || !draft || draft.status !== "draft") throw appError(409, "DRAFT_UNAVAILABLE", "This email draft is no longer available to send.");
    if (!permittedCaseRecipients(app).has(normalizeEmail(draft.recipientEmail))) throw appError(403, "RECIPIENT_NOT_PERMITTED", "Contact permission no longer allows this email to be sent.");
    const sentAt = nowIso();
    const message = { ...draft, status: "sent", sentAt, sentBy: session.email, updatedAt: sentAt, deliveryStatus: "queued" };
    const audit = createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: app.invitationId, type: "staff.case_email_queued", at: sentAt, actorType: "staff", actorId: session.email, details: { messageId, purpose: draft.purpose } });
    const payload = { to: draft.recipientEmail, ...staffCaseEmail({ subject: draft.subject, body: draft.body }), tags: { workflow: "application_case", message_type: "staff_case_email", record_id: applicationId, case_message_id: messageId }, _tracking: { kind: "case_message", applicationId, messageId } };
    await store.saveCaseMessage({ applicationId, message, expectedStatus: "draft", outboxEvents: [emailOutbox(payload, clock())], auditEvents: [audit] });
    await dispatchOutbox(20);
    return { message };
  }

  async function listStaffMeetings(event) {
    await requireStaffSession(event);
    const [series, invitations] = await Promise.all([
      store.listMeetingSeries(),
      store.listMeetingInvitations ? store.listMeetingInvitations() : []
    ]);
    return { series: await Promise.all(series.map(async item => {
      const slots = await store.listMeetingSlots(item.id);
      const seriesInvitations = invitations.filter(invitation => invitation.seriesId === item.id);
      const bookingEntries = await Promise.all(seriesInvitations.filter(invitation => invitation.bookingId).map(async invitation => ({ invitation, booking: await store.getMeetingBooking?.(item.id, invitation.bookingId) })));
      const bookingByInvitation = new Map(bookingEntries.map(entry => [entry.invitation.id, entry.booking]));
      return {
        ...item,
        slots,
        invitations: seriesInvitations.map(invitation => {
          const booking = bookingByInvitation.get(invitation.id);
          return { id: invitation.id, applicationId: invitation.applicationId, recipientName: invitation.recipientName, recipientEmail: invitation.recipientEmail, status: invitation.status, createdAt: invitation.createdAt, expiresAt: invitation.expiresAt, booking: booking ? { id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, changedAt: booking.changedAt || "", revision: booking.revision || 1 } : null };
        })
      };
    })) };
  }

  async function createStaffMeetingSeries(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    const title = safeText(body.title, 160);
    const hostName = safeText(body.hostName, 160);
    const location = safeText(body.location, 300);
    const durationMinutes = Math.max(10, Math.min(180, Number(body.durationMinutes) || 30));
    if (!title || !hostName || !location) throw appError(422, "MEETING_SERIES_INCOMPLETE", "Complete the meeting title, host and location.");
    const createdAt = nowIso();
    const series = { id: id("meeting-series"), title, hostName, location, durationMinutes, status: "open", createdAt, createdBy: session.email };
    const audit = createAuditEvent({ workflow: "meetings", recordId: series.id, type: "meeting.series_created", at: createdAt, actorType: "staff", actorId: session.email, details: { durationMinutes } });
    await store.createMeetingSeries(series, [audit]);
    return { series };
  }

  async function createStaffMeetingSlot(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    const seriesId = safeText(body.seriesId, 200);
    const series = await store.getMeetingSeries(seriesId);
    const startsAtMs = Date.parse(body.startsAt || "");
    if (!series || series.status !== "open") throw appError(404, "MEETING_SERIES_NOT_FOUND", "Select an open meeting schedule.");
    if (!Number.isFinite(startsAtMs) || startsAtMs <= clock()) throw appError(422, "INVALID_MEETING_TIME", "Choose a future meeting time.");
    const createdAt = nowIso();
    const slot = { id: id("meeting-slot"), seriesId, startsAt: iso(startsAtMs), endsAt: iso(startsAtMs + Number(series.durationMinutes) * 60_000), status: "available", createdAt, createdBy: session.email };
    const audit = createAuditEvent({ workflow: "meetings", recordId: slot.id, type: "meeting.slot_created", at: createdAt, actorType: "staff", actorId: session.email, details: { seriesId, startsAt: slot.startsAt } });
    await store.createMeetingSlot(slot, [audit]);
    return { slot };
  }

  async function createStaffMeetingSlots(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 30_000);
    const seriesId = safeText(body.seriesId, 200);
    const requestedTimes = Array.isArray(body.startsAt) ? body.startsAt : [];
    if (!requestedTimes.length || requestedTimes.length > 40) throw appError(422, "MEETING_TIMES_INVALID", "Add between 1 and 40 meeting times.");
    const series = await store.getMeetingSeries(seriesId);
    if (!series || series.status !== "open") throw appError(404, "MEETING_SERIES_NOT_FOUND", "Select an open meeting schedule.");
    const startsAtValues = requestedTimes.map(value => Date.parse(value || ""));
    if (startsAtValues.some(value => !Number.isFinite(value) || value <= clock())) throw appError(422, "INVALID_MEETING_TIME", "Every meeting time must be in the future.");
    const uniqueTimes = [...new Set(startsAtValues)].sort((left, right) => left - right);
    if (uniqueTimes.length !== startsAtValues.length) throw appError(422, "DUPLICATE_MEETING_TIME", "Remove duplicate meeting times before saving.");
    const existing = await store.listMeetingSlots(seriesId);
    const existingStarts = new Set(existing.map(slot => Date.parse(slot.startsAt)));
    if (uniqueTimes.some(value => existingStarts.has(value))) throw appError(409, "MEETING_TIME_EXISTS", "One of these times is already in the schedule. Refresh and remove the duplicate.");
    const createdAt = nowIso();
    const slots = uniqueTimes.map(startsAtMs => ({ id: id("meeting-slot"), seriesId, startsAt: iso(startsAtMs), endsAt: iso(startsAtMs + Number(series.durationMinutes) * 60_000), status: "available", createdAt, createdBy: session.email }));
    const audits = slots.map(slot => createAuditEvent({ workflow: "meetings", recordId: slot.id, type: "meeting.slot_created", at: createdAt, actorType: "staff", actorId: session.email, details: { seriesId, startsAt: slot.startsAt, creationMode: "batch" } }));
    await store.createMeetingSlots(slots, audits);
    return { slots };
  }

  async function inviteApplicationToMeeting(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    if (body.confirmation !== "Send meeting invitation") throw appError(422, "SEND_CONFIRMATION_REQUIRED", "Confirm the reviewed meeting invitation before sending.");
    const applicationId = safeText(body.applicationId, 200);
    const seriesId = safeText(body.seriesId, 200);
    const recipientEmail = normalizeEmail(body.recipientEmail);
    const [app, series] = await Promise.all([store.getApplication(applicationId), store.getMeetingSeries(seriesId)]);
    const recipient = app && permittedCaseRecipients(app).get(recipientEmail);
    if (!app || !series || series.status !== "open") throw appError(404, "MEETING_CONTEXT_NOT_FOUND", "The application or meeting schedule was not found.");
    if (!recipient) throw appError(403, "RECIPIENT_NOT_PERMITTED", "This person is not authorised to receive a meeting invitation.");
    const rawToken = token();
    const createdAt = nowIso();
    const expiresAt = clock() + MEETING_INVITATION_LIFETIME_MS;
    const invitation = { id: id("meeting-invite"), applicationId, seriesId, recipientEmail, recipientName: recipient.name, status: "pending", createdAt, createdBy: session.email, expiresAt, scopeKey: sha256(`${seriesId}:${applicationId}:${recipientEmail}`) };
    const bookingUrl = `${meetingPageUrl}?invite=${encodeURIComponent(rawToken)}`;
    const studentName = [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" ") || "your child";
    const email = meetingBookingInvitation({ firstName: recipient.name.split(/\s+/)[0] || "Parent/Guardian", studentName, seriesTitle: series.title, bookingUrl, expiresAt: invitationDate(expiresAt) });
    const audit = createAuditEvent({ workflow: "meetings", recordId: invitation.id, type: "meeting.invitation_queued", at: createdAt, actorType: "staff", actorId: session.email, details: { applicationId, seriesId } });
    await store.createMeetingInvitation({ invitation, tokenHash: sha256(rawToken), outboxEvents: [emailOutbox({ to: recipientEmail, ...email, tags: { workflow: "meetings", message_type: "meeting_invitation", record_id: invitation.id } }, clock())], auditEvents: [audit] });
    await dispatchOutbox(20);
    return { invitation: { id: invitation.id, status: invitation.status, createdAt, expiresAt: iso(expiresAt), recipientEmail } };
  }

  async function requestMeetingCode(event) {
    const body = parseBody(event, 20_000);
    const tokenHash = sha256(safeText(body.invite, 1000));
    const email = normalizeEmail(body.email);
    for (const [key, limit, seconds] of [[`meeting-cooldown:${tokenHash}:${sha256(email)}`, 1, 30], [`meeting-invite:${tokenHash}`, 5, 1800], [`meeting-email:${sha256(email)}`, 5, 1800]]) if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another verification code.");
    const invitation = await store.getMeetingInvitation(tokenHash);
    const challengeId = id("challenge");
    if (["pending", "booked"].includes(invitation?.status) && invitation.expiresAt > clock() && invitation.recipientEmail === email) {
      const verificationCode = code();
      await store.putChallenge({ id: challengeId, purpose: "meeting_booking", subjectHash: tokenHash, email, meetingInvitationId: invitation.id, codeHmac: hmac(otpSecret, `${challengeId}:${verificationCode}`), attempts: 0, maxAttempts: 5, createdAt: clock(), expiresAt: clock() + 600_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
      await mailer.send({ to: email, ...applicationOtp({ code: verificationCode }), tags: { workflow: "meetings", message_type: "meeting_otp", record_id: invitation.id } });
    }
    return { challengeId, expiresInSeconds: 600, resendAfterSeconds: 30, message: "If the invitation and email address match, a verification code has been sent." };
  }

  async function verifyMeetingCode(event) {
    const body = parseBody(event, 20_000);
    const tokenHash = sha256(safeText(body.invite, 1000));
    const challengeId = safeText(body.challengeId, 200);
    const [challenge, invitation] = await Promise.all([store.getChallenge(challengeId), store.getMeetingInvitation(tokenHash)]);
    if (!challenge || challenge.purpose !== "meeting_booking" || challenge.subjectHash !== tokenHash || !invitation || invitation.id !== challenge.meetingInvitationId || !["pending", "booked"].includes(invitation.status) || invitation.expiresAt <= clock()) throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code.");
    const consumed = await store.consumeChallenge(challengeId, hmac(otpSecret, `${challengeId}:${safeText(body.code, 12)}`), clock());
    if (!consumed) { await store.failChallenge(challengeId); throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code."); }
    const rawSession = token();
    await store.putSession({ tokenHash: sha256(rawSession), scope: "meeting_booking", meetingInvitationId: invitation.id, createdAt: clock(), expiresAt: clock() + 30 * 60_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
    return { sessionToken: rawSession, expiresInSeconds: 1800 };
  }

  async function getMeetingContext(event) {
    const session = await requireSession(event, "meeting_booking");
    const invitation = await store.getMeetingInvitationById(session.meetingInvitationId);
    if (!invitation || !["pending", "booked"].includes(invitation.status) || invitation.expiresAt <= clock()) throw appError(409, "MEETING_INVITATION_UNAVAILABLE", "This meeting invitation is no longer available.");
    const [series, app, slots, booking] = await Promise.all([
      store.getMeetingSeries(invitation.seriesId),
      store.getApplication(invitation.applicationId),
      store.listMeetingSlots(invitation.seriesId),
      invitation.bookingId ? store.getMeetingBooking(invitation.seriesId, invitation.bookingId) : null
    ]);
    if (!series || !app) throw appError(404, "MEETING_CONTEXT_NOT_FOUND", "The meeting schedule is no longer available.");
    return {
      invitation: { id: invitation.id, recipientName: invitation.recipientName, maskedEmail: maskEmail(invitation.recipientEmail) },
      series: { id: series.id, title: series.title, hostName: series.hostName, location: series.location, durationMinutes: series.durationMinutes },
      studentName: [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" "),
      booking: booking ? { id: booking.id, slotId: booking.slotId, startsAt: booking.startsAt, endsAt: booking.endsAt, changedAt: booking.changedAt || "", revision: booking.revision || 1 } : null,
      slots: slots.filter(slot => slot.status === "available" && Date.parse(slot.startsAt) > clock()).map(slot => ({ id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt }))
    };
  }

  async function bookMeeting(event) {
    const session = await requireSession(event, "meeting_booking");
    const body = parseBody(event, 20_000);
    const invitation = await store.getMeetingInvitationById(session.meetingInvitationId);
    if (!invitation || !["pending", "booked"].includes(invitation.status) || invitation.expiresAt <= clock()) throw appError(409, "MEETING_INVITATION_UNAVAILABLE", "This meeting invitation is no longer available.");
    const [series, app, slots, currentBooking] = await Promise.all([
      store.getMeetingSeries(invitation.seriesId),
      store.getApplication(invitation.applicationId),
      store.listMeetingSlots(invitation.seriesId),
      invitation.bookingId ? store.getMeetingBooking(invitation.seriesId, invitation.bookingId) : null
    ]);
    if (!series || !app) throw appError(404, "MEETING_CONTEXT_NOT_FOUND", "The meeting schedule is no longer available.");
    const slot = slots.find(item => item.id === safeText(body.slotId, 200));
    if (currentBooking?.slotId === slot?.id) return { booking: { id: currentBooking.id, startsAt: currentBooking.startsAt, endsAt: currentBooking.endsAt, title: series.title, location: series.location }, changed: false };
    if (!slot || slot.status !== "available" || Date.parse(slot.startsAt) <= clock()) throw appError(409, "MEETING_SLOT_UNAVAILABLE", "This meeting time is no longer available.");
    const createdAt = nowIso();
    if (currentBooking && Date.parse(currentBooking.startsAt) <= clock()) throw appError(409, "MEETING_CHANGE_CLOSED", "This meeting has already started and can no longer be changed online.");
    const changed = Boolean(currentBooking);
    const booking = currentBooking
      ? { ...currentBooking, slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, changedAt: createdAt, revision: Number(currentBooking.revision || 1) + 1, manageUntil: Date.parse(slot.startsAt), previousTimes: [...(currentBooking.previousTimes || []), { slotId: currentBooking.slotId, startsAt: currentBooking.startsAt, endsAt: currentBooking.endsAt, changedAt: createdAt }].slice(-20) }
      : { id: id("meeting-booking"), applicationId: app.id, invitationId: invitation.id, seriesId: series.id, slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, status: "confirmed", createdAt, revision: 1, manageUntil: Date.parse(slot.startsAt), previousTimes: [] };
    const studentName = [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" ") || "your child";
    const startsAt = new Date(slot.startsAt).toLocaleString("en-AU", { dateStyle: "full", timeStyle: "short", timeZone: "Australia/Melbourne" });
    const email = meetingBookingConfirmation({ firstName: invitation.recipientName.split(/\s+/)[0] || "Parent/Guardian", studentName, seriesTitle: series.title, startsAt, location: series.location, changed, canManage: true });
    const audit = createAuditEvent({ workflow: "meetings", recordId: booking.id, type: changed ? "meeting.booking_changed" : "meeting.booked", at: createdAt, actorType: "family", actorId: maskEmail(invitation.recipientEmail), details: { applicationId: app.id, seriesId: series.id, slotId: slot.id, previousSlotId: currentBooking?.slotId || "" } });
    const outboxEvents = [emailOutbox({ to: invitation.recipientEmail, ...email, tags: { workflow: "meetings", message_type: changed ? "meeting_changed" : "meeting_confirmation", record_id: booking.id } }, clock())];
    if (changed) {
      const previousSlot = slots.find(item => item.id === currentBooking.slotId);
      if (!previousSlot || previousSlot.status !== "booked" || previousSlot.bookingId !== currentBooking.id) throw appError(409, "MEETING_BOOKING_CONFLICT", "The current booking changed before it could be updated. Refresh and try again.");
      await store.changeMeetingSlot({ seriesId: series.id, previousSlot, slot, invitation, booking, outboxEvents, auditEvents: [audit] });
    } else {
      await store.bookMeetingSlot({ seriesId: series.id, slot, invitation, booking, outboxEvents, auditEvents: [audit] });
    }
    await dispatchOutbox(20);
    return { booking: { id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, title: series.title, location: series.location }, changed };
  }

  async function getStaffApplicationRevision(event) {
    const session = await requireStaffSession(event);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    const revisionKey = safeText(body.revisionKey, 80);
    if (!/^REV#\d{8}#[A-Z0-9_]{1,40}$/.test(revisionKey)) throw appError(422, "INVALID_REVISION", "Select a valid saved revision.");
    const app = await store.getApplication(applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    const revision = await store.getApplicationRevision(applicationId, revisionKey);
    if (!revision) throw appError(404, "REVISION_NOT_FOUND", "The saved revision was not found.");
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "staff.application_revision_viewed", at: nowIso(), actorType: "staff", actorId: session.email, details: { role: session.role, revisionKey, revision: revision.revision } }));
    return { revision: { revisionKey, revision: revision.revision, kind: revision.kind, status: revision.status, stage: revision.stage, savedAt: revision.savedAt, saveMode: revision.saveMode, changedFields: revision.changedFields || [], formVersion: revision.formVersion, formDefinitionHash: revision.formDefinitionHash, schemaVersion: revision.schemaVersion, values: revision.values || {} } };
  }

  async function createStaffInvitation(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    if (!await store.checkRateLimit(`staff-invite:${sha256(session.email)}`, 30, 3600)) throw appError(429, "STAFF_RATE_LIMIT", "The hourly invitation limit has been reached. Wait before creating another invitation.");
    const sourceEoiId = safeText(body.sourceEoiId, 200);
    if (sourceEoiId) {
      const existing = await store.findApplicationBySourceEoi(sourceEoiId);
      if (existing) throw appError(409, "EOI_ALREADY_LINKED", "This expression of interest is already linked to an application.", { applicationId: existing.id });
    }
    const result = await createApplicationInvitation({ store, recipientEmail: body.recipientEmail, firstName: safeText(body.firstName, 120), lastName: safeText(body.lastName, 120), sourceEoiId, createdBy: session.email, applicationUrl: applicationPageUrl, clock });
    await dispatchOutbox(50);
    return { applicationId: result.applicationId, invitationId: result.invitationId, sourceEoiId: result.sourceEoiId, recipientEmail: result.recipientEmail, message: "The application invitation has been sent." };
  }

  async function resendStaffInvitation(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    if (!await store.checkRateLimit(`staff-resend:${sha256(session.email)}`, 30, 3600)) throw appError(429, "STAFF_RATE_LIMIT", "The hourly resend limit has been reached. Wait before resending another invitation.");
    const result = await resendApplicationInvitation({ store, invitationId: safeText(body.invitationId, 200), createdBy: session.email, applicationUrl: applicationPageUrl, clock });
    await dispatchOutbox(50);
    return { ...result, message: "A new private invitation link has been sent. The earlier link no longer works." };
  }

  async function renewStaffInvitationAccess(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    if (!await store.checkRateLimit(`staff-renew-access:${sha256(session.email)}`, 20, 3600)) throw appError(429, "STAFF_RATE_LIMIT", "The hourly invitation-access renewal limit has been reached. Wait before trying again.");
    const result = await renewApplicationInvitationAccess({
      store,
      applicationId: safeText(body.applicationId, 200),
      invitationId: safeText(body.invitationId, 200),
      operationId: safeText(body.operationId, 200),
      createdBy: session.email,
      applicationUrl: applicationPageUrl,
      clock
    });
    await dispatchOutbox(50);
    return { ...result, message: "Access to the existing application has been renewed. A new private invitation link has been sent, and saved progress was preserved." };
  }

  async function changeStaffContactPermission(event) {
    const session = await requireStaffSession(event, ["admin", "admissions"]);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    const guardianId = safeText(body.guardianId, 200);
    const requested = safeText(body.permission, 120);
    if (body.confirmation !== "I confirm this authorised contact-permission change") throw appError(422, "EXPLICIT_CONFIRMATION_REQUIRED", "Enter the required confirmation before changing contact permission.");
    if (![CONTACT_PERMISSION_YES, CONTACT_PERMISSION_NO].includes(requested)) throw appError(422, "CONTACT_PERMISSION_INVALID", "Choose an explicit contact-permission value.");
    const app = await store.getApplication(applicationId);
    const control = app && signerControl(app, guardianId);
    if (!app || !control || control.guardianIndex === 0) throw appError(404, "SIGNER_NOT_FOUND", "The additional parent or guardian was not found.");
    const operation = requested === CONTACT_PERMISSION_YES ? "staff_contact_permission_enabled" : "staff_contact_permission_disabled";
    const idempotency = operationIdempotency(event, operation, app.id, guardianId);
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;
    if (control.signatureStatus === "complete" || app.status === "submitted") throw appError(409, "SIGNATURE_COMPLETE", "Contact permission cannot be changed after this signature is complete.");
    const allowed = requested === CONTACT_PERMISSION_YES;
    if (allowed === control.contactPermission) return { applicationId, guardianId, status: statusContext(app), message: "Contact permission is already set to this value." };
    if (!await store.checkRateLimit(`staff-contact-permission:${sha256(session.email)}`, 20, 3600)) throw appError(429, "STAFF_RATE_LIMIT", "The hourly contact-permission change limit has been reached.");
    if (allowed) {
      if (!/^\S+@\S+\.\S+$/.test(control.currentEmail)) throw appError(422, "SIGNATURE_RECIPIENT_REQUIRED", "A valid application contact email is required before contact can be permitted.");
      const remainingSuppressed = app.signerControls.some(item => item.guardianId !== guardianId && item.signatureStatus === "suppressed");
      const nextApp = { ...app, requiresStaffReview: remainingSuppressed };
      const permittedControl = { ...control, contactPermission: true, contactPermissionValue: CONTACT_PERMISSION_YES, signatureStatus: "pending", requestStatus: "pending", contactPermissionChangedAt: nowIso(), contactPermissionChangedBy: session.email };
      return replacePendingSignatureRequest({ event, app: nextApp, control: permittedControl, actorType: "staff", actorId: session.email, operation });
    }
    if (!pendingElectronicControl(control)) throw appError(409, "SIGNATURE_REQUEST_UNAVAILABLE", "There is no pending electronic request to suppress.");
    const now = clock();
    const changedAt = iso(now);
    const nextControl = { ...control, contactPermission: false, contactPermissionValue: CONTACT_PERMISSION_NO, signatureStatus: "suppressed", requestStatus: "suppressed", taskTokenHash: "", previousLinkRevokedAt: changedAt, contactPermissionChangedAt: changedAt, contactPermissionChangedBy: session.email };
    const controls = app.signerControls.map(item => item.guardianId === guardianId ? nextControl : item);
    const hasPending = controls.some(pendingElectronicControl);
    const next = { ...app, signerControls: controls, signatureControlRevision: Number(app.signatureControlRevision || 0) + 1, requiresStaffReview: true, status: hasPending ? "pending_signatures" : "staff_review_required", updatedAt: changedAt };
    const result = { applicationId, guardianId, status: statusContext(next), message: "Contact permission was changed to Do not contact. The automated signing request was cancelled." };
    idempotency.result = result;
    const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.staff_contact_permission_disabled", at: changedAt, actorType: "staff", actorId: session.email, stage: "guardian_signatures", details: { guardianId, previousLinkRevoked: true, explicitConfirmation: true } });
    const guardian = splitApplication(app.values, app.id, app.guardianCount, app.emergencyCount || 2).guardians[control.guardianIndex];
    await store.replaceSignatureRequest({ applicationId: app.id, expectedControlRevision: app.signatureControlRevision || 0, previousTaskTokenHash: control.taskTokenHash, application: next, nextTask: null, idempotency, outboxEvents: [sheetOutbox(sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]), now), sheetOutbox(sheetOperation("application", "Guardians", guardianRow(next, guardian, control.guardianIndex, "suppressed"), ["application_id", "guardian_id"]), now), sheetOutbox(auditSheetOperation(audit), now)], auditEvents: [audit] });
    const revoked = await store.revokeSigningArtifacts?.(control.taskTokenHash, changedAt, "staff_contact_permission_disabled") || { challenges: 0, sessions: 0 };
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.signature_security_artifacts_revoked", at: nowIso(), actorType: "staff", actorId: session.email, stage: "guardian_signatures", details: { guardianId, challengesRevoked: revoked.challenges, sessionsRevoked: revoked.sessions } }));
    await dispatchOutbox(20);
    return result;
  }

  function acceptedApplicationLinkRequest() {
    return {
      accepted: true,
      message: "If the email address can receive an application link, it will arrive shortly. Please check your inbox and junk folder."
    };
  }

  function requestNameParts(value) {
    const parentGuardianName = safeText(value, 120).replace(/\s+/g, " ").trim();
    if (parentGuardianName.length < 2 || /[\u0000-\u001f\u007f]/.test(parentGuardianName)) throw appError(422, "PARENT_NAME_REQUIRED", "Enter the parent or guardian name.");
    const parts = parentGuardianName.split(" ");
    return {
      parentGuardianName,
      firstName: parts.length === 1 ? parts[0] : parts.slice(0, -1).join(" "),
      lastName: parts.length === 1 ? "" : parts.at(-1)
    };
  }

  async function submitApplicationLinkRequest(event) {
    const body = parseBody(event, 12_000);
    const result = acceptedApplicationLinkRequest();
    const requestKey = safeText(headers(event)["idempotency-key"], 200);
    if (!/^[A-Za-z0-9._:-]{16,200}$/.test(requestKey)) throw appError(422, "INVALID_IDEMPOTENCY_KEY", "Refresh the page and request the application link again.");
    const idempotency = { keyHash: sha256(`application_link_request:${requestKey}`), operation: "application_link_request", createdAt: nowIso(), ttl: Math.floor((clock() + 30 * 86400_000) / 1000), result };
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;

    // The hidden field and minimum elapsed time absorb simple automated submissions without revealing the trap.
    const startedAt = Number(body.startedAt || 0);
    if (safeText(body.website, 500) || (startedAt > 0 && clock() - startedAt < 500)) return result;

    const { parentGuardianName, firstName, lastName } = requestNameParts(body.parentGuardianName);
    const recipientEmail = normalizeEmail(body.email);
    if (recipientEmail.length > 254 || !/^\S+@\S+\.\S+$/.test(recipientEmail)) throw appError(422, "INVALID_EMAIL", "Enter a valid email address.");

    const now = clock();
    const requestedAt = iso(now);
    const emailHash = sha256(recipientEmail);
    const fingerprint = networkFingerprint(event);
    for (const [key, limit, seconds] of [
      [`application-request-network-hour:${fingerprint}`, APPLICATION_REQUEST_NETWORK_HOURLY_LIMIT, 3600],
      [`application-request-network-day:${fingerprint}`, APPLICATION_REQUEST_NETWORK_DAILY_LIMIT, 86400],
      [`application-request-email-hour:${emailHash}`, 3, 3600],
      [`application-request-email-day:${emailHash}`, 5, 86400]
    ]) {
      if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "APPLICATION_REQUEST_RATE_LIMIT", "Please wait before requesting another link, or contact enrolment@ffe.org.au for help.");
    }

    const requestId = id("request");
    const applicationRequestContext = { requestId, parentGuardianName, emailHash, requestedAt, networkFingerprint: fingerprint, idempotency };
    const existingIndex = await store.getApplicationRequestByEmailHash?.(emailHash);
    let existingInvitation = existingIndex
      ? await store.getInvitationById(existingIndex.invitationId)
      : await store.findInvitationByRecipientEmail?.(recipientEmail);
    let recoveredMissingInvitation = false;

    // Invitation indexes expire after their links do. Recover only through the permanent,
    // email-bound request index and application so a repeat request cannot duplicate a family.
    if (existingIndex && !existingInvitation) {
      const indexedApplication = await store.getApplication(existingIndex.applicationId);
      if (indexedApplication) {
        if (normalizeEmail(indexedApplication.recipientEmail) !== recipientEmail || indexedApplication.invitationId !== existingIndex.invitationId) {
          throw appError(409, "APPLICATION_REQUEST_CONFLICT", "The existing family invitation could not be safely matched. Contact enrolment@ffe.org.au for help.");
        }
        const relatedApplications = store.listApplicationsByInvitationId
          ? await store.listApplicationsByInvitationId(existingIndex.invitationId)
          : [indexedApplication];
        const applicationIds = [...new Set((relatedApplications.length ? relatedApplications : [indexedApplication]).map(item => item.id).filter(Boolean))];
        existingInvitation = {
          id: existingIndex.invitationId,
          applicationId: indexedApplication.id,
          applicationIds,
          familyRevision: 0,
          contactId: indexedApplication.contactId,
          studentId: indexedApplication.studentId,
          recipientEmail,
          firstName: indexedApplication.values?.app_guardian_0_first || firstName,
          lastName: indexedApplication.values?.app_guardian_0_last || lastName,
          sourceEoiId: indexedApplication.sourceEoiId || "",
          invitationSource: indexedApplication.invitationSource || "public_application_request",
          status: "expired",
          createdAt: indexedApplication.createdAt || requestedAt,
          firstSentAt: existingIndex.firstRequestedAt || indexedApplication.createdAt || requestedAt,
          sendCount: Number(existingIndex.requestCount || 0),
          tokenHash: "",
          ...recordFormReference(indexedApplication, "application")
        };
        recoveredMissingInvitation = true;
      }
    }

    if (!existingInvitation) {
      await createApplicationInvitation({ store, recipientEmail, firstName, lastName, createdBy: "public_application_request", applicationUrl: applicationPageUrl, clock, invitationSource: "public_application_request", applicationRequestContext });
      await dispatchOutbox(50);
      return result;
    }

    if (normalizeEmail(existingInvitation.recipientEmail) !== recipientEmail) throw appError(409, "APPLICATION_REQUEST_CONFLICT", "The existing family invitation could not be safely matched. Contact enrolment@ffe.org.au for help.");
    const applications = await getInvitationApplications(store, existingInvitation);
    const application = applications.find(item => item.id === existingInvitation.applicationId) || applications[0];
    if (!application) throw appError(409, "APPLICATION_REQUEST_RECOVERY_REQUIRED", "The existing family invitation needs staff review. Contact enrolment@ffe.org.au for help.");

    const rawToken = token();
    const tokenHash = sha256(rawToken);
    const expiresAt = null;
    const invitation = {
      ...existingInvitation,
      status: "active",
      tokenHash,
      expiryPolicy: "none",
      expiresAt,
      lastSentAt: requestedAt,
      sendCount: Number(existingInvitation.sendCount || 0) + 1,
      invitationSource: existingInvitation.invitationSource || (existingInvitation.sourceEoiId ? "staff_eoi_linked" : "staff_direct"),
      lastRequestSource: "public_application_request"
    };
    const invitationUrl = `${applicationPageUrl}${applicationPageUrl.includes("?") ? "&" : "?"}workflow=application&invite=${encodeURIComponent(rawToken)}`;
    const greeting = existingInvitation.firstName || firstName;
    const message = applicationInvitation({ firstName: greeting, studentName: "", entryLevel: "", entryYear: "", invitationUrl, expiresAt: null, linked: false, requested: true });
    const applicationRequest = { id: requestId, parentGuardianName, recipientEmail, emailHash, status: "invitation_queued", outcome: "reissued", invitationId: invitation.id, applicationId: application.id, contactId: invitation.contactId, requestedAt, networkFingerprint: fingerprint, formVersion: APPLICATION_REQUEST_CONTRACT.formVersion, formDefinitionHash: APPLICATION_REQUEST_CONTRACT.definitionHash, schemaVersion: APPLICATION_REQUEST_CONTRACT.schemaVersion };
    const requestEmailIndex = { emailHash, invitationId: invitation.id, applicationId: application.id, contactId: invitation.contactId, firstRequestId: existingIndex?.firstRequestId || requestId, latestRequestId: requestId, firstRequestedAt: existingIndex?.firstRequestedAt || requestedAt, lastRequestedAt: requestedAt, requestCount: Number(existingIndex?.requestCount || 0) + 1 };
    const audit = createAuditEvent({ workflow: "operations", recordId: requestId, type: "application.request_link_invitation_reissued", at: requestedAt, actorType: "public", actorId: invitation.contactId, details: { invitationId: invitation.id, applicationId: application.id, priorSource: invitation.invitationSource } });
    const operations = [
      sheetOperation("operations", "Application Link Requests", { request_id: requestId, requested_at: requestedAt, parent_guardian_name: parentGuardianName, recipient_email: recipientEmail, status: applicationRequest.status, outcome: applicationRequest.outcome, invitation_id: invitation.id, application_id: application.id, form_version: applicationRequest.formVersion, form_definition_hash: applicationRequest.formDefinitionHash, schema_version: applicationRequest.schemaVersion }, ["request_id"]),
      sheetOperation("operations", "Application Invitations", { invitation_id: invitation.id, application_id: invitation.applicationId, application_ids_json: invitationApplicationIds(invitation), recipient_contact_id: invitation.contactId, recipient_email: invitation.recipientEmail, student_id: invitation.studentId, source_eoi_id: invitation.sourceEoiId || "", invitation_source: invitation.invitationSource, status: invitation.status, created_at: invitation.createdAt, expires_at: invitationExpiryIso(invitation), first_sent_at: invitation.firstSentAt, last_sent_at: requestedAt, send_count: invitation.sendCount, ...projectionVersion(application, "application") }, ["invitation_id"]),
      auditSheetOperation(audit),
      emailEvent({ messageType: "application_link_requested", workflow: "application_link_request", recordId: requestId, recipientEmail, at: requestedAt })
    ];
    await store.reissueInvitationForApplicationRequest({ invitation, previousTokenHash: existingInvitation.tokenHash || "", previousInvitationExists: !recoveredMissingInvitation, tokenHash, applicationRequest, requestEmailIndex, idempotency, outboxEvents: [emailOutbox({ to: recipientEmail, ...message, tags: { workflow: "application_link_request", message_type: "application_link_requested", record_id: requestId } }, now), ...operations.map(operation => sheetOutbox(operation, now))], auditEvents: [audit] });
    await dispatchOutbox(50);
    return result;
  }

  function acceptedCommunityEnquiry() {
    return { accepted: true, message: "Thank you. Your enquiry has been sent to Rosewood College." };
  }

  async function submitCommunityEnquiry(event) {
    const body = parseBody(event, 16_000);
    const result = acceptedCommunityEnquiry();
    const requestKey = safeText(headers(event)["idempotency-key"], 200);
    if (!/^[A-Za-z0-9._:-]{16,200}$/.test(requestKey)) throw appError(422, "INVALID_IDEMPOTENCY_KEY", "Refresh the page and send your enquiry again.");
    const idempotency = { keyHash: sha256(`community_enquiry:${requestKey}`), operation: "community_enquiry", createdAt: nowIso(), ttl: Math.floor((clock() + 30 * 86400_000) / 1000), result };
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;

    const startedAt = Number(body.startedAt || 0);
    if (safeText(body.website, 500) || (startedAt > 0 && clock() - startedAt < 500)) return result;

    const rawName = String(body.name ?? "").trim().replace(/\s+/g, " ");
    if (rawName.length < 2 || rawName.length > 120 || /[\u0000-\u001f\u007f]/.test(rawName)) throw appError(422, "ENQUIRY_NAME_REQUIRED", "Enter your name.");
    const email = normalizeEmail(body.email);
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) throw appError(422, "INVALID_EMAIL", "Enter a valid email address.");
    const interest = String(body.interest ?? "").trim();
    if (!COMMUNITY_ENQUIRY_INTERESTS.has(interest)) throw appError(422, "ENQUIRY_INTEREST_REQUIRED", "Choose why you are getting in touch.");
    const rawMessage = String(body.message ?? "").trim();
    if (rawMessage.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawMessage)) throw appError(422, "ENQUIRY_MESSAGE_INVALID", "Keep your message to 4,000 characters or fewer.");

    const now = clock();
    const submittedAt = iso(now);
    const emailHash = sha256(email);
    const fingerprint = networkFingerprint(event);
    for (const [key, limit, seconds] of [
      [`community-enquiry-network-hour:${fingerprint}`, 100, 3600],
      [`community-enquiry-network-day:${fingerprint}`, 500, 86400],
      [`community-enquiry-email-hour:${emailHash}`, 3, 3600],
      [`community-enquiry-email-day:${emailHash}`, 5, 86400]
    ]) {
      if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "COMMUNITY_ENQUIRY_RATE_LIMIT", "Please wait before sending another enquiry, or email info@ffe.org.au.");
    }

    const enquiryId = id("enquiry");
    const reference = `ENQ-${new Date(now).getFullYear()}-${token(5).toUpperCase()}`;
    const record = { id: enquiryId, reference, status: "received", name: rawName, email, interest, message: rawMessage, submittedAt, networkFingerprint: fingerprint, source: "discover_rosewood", schemaVersion: COMMUNITY_ENQUIRY_CONTRACT.schemaVersion, formVersion: COMMUNITY_ENQUIRY_CONTRACT.formVersion, formDefinitionHash: COMMUNITY_ENQUIRY_CONTRACT.definitionHash };
    const audit = createAuditEvent({ workflow: "community_enquiry", recordId: enquiryId, type: "community_enquiry.received", at: submittedAt, actorType: "public", actorId: enquiryId, details: { reference, interest, source: record.source } });
    const notification = communityEnquiryNotification({ reference, name: rawName, email, interest, message: rawMessage, submittedAt });
    const persisted = await store.createCommunityEnquiry(record, [emailOutbox({ to: communityEnquiryNotificationEmail, replyTo: email, ...notification, tags: { workflow: "community_enquiry", message_type: "new_enquiry_notification", record_id: enquiryId } }, now)], [audit], idempotency);
    if (persisted?.deduplicated) return persisted.result || result;
    await dispatchOutbox(20);
    return result;
  }

  async function submitEoi(event) {
    const definition = await ensureDefinition(store, "eoi", currentFormDefinition("eoi").formVersion);
    const values = EOI_VALIDATORS.get(definition.formVersion)(parseBody(event).values, definition.formVersion, new Date(clock()));
    const now = clock();
    const requestKey = safeText(headers(event)["idempotency-key"], 200);
    if (requestKey && !/^[A-Za-z0-9._:-]{16,200}$/.test(requestKey)) throw appError(422, "INVALID_IDEMPOTENCY_KEY", "Refresh the page and submit the expression of interest again.");
    const stableValues = JSON.stringify(Object.fromEntries(Object.entries(values).sort(([left], [right]) => left.localeCompare(right))));
    const fingerprint = networkFingerprint(event);
    const deduplicationValue = requestKey || `${Math.floor(now / 86400_000)}:${fingerprint}:${sha256(stableValues)}`;
    const idempotency = { keyHash: sha256(`eoi_submission:${deduplicationValue}`), operation: "eoi_submission", createdAt: iso(now), ttl: Math.floor((now + 30 * 86400_000) / 1000) };
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;
    const emailHash = sha256(values.eoi_email);
    for (const [key, limit, seconds] of [
      [`eoi-network-hour:${fingerprint}`, 10, 3600],
      [`eoi-network-day:${fingerprint}`, 30, 86400],
      [`eoi-email-hour:${emailHash}`, 5, 3600],
      [`eoi-email-day:${emailHash}`, 10, 86400]
    ]) {
      if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "EOI_RATE_LIMIT", "Too many Expression of Interest submissions were received. Please wait before trying again or contact enrolment@ffe.org.au.");
    }
    const submittedAt = iso(now);
    const eoiId = id("eoi");
    const contactId = id("contact");
    const studentId = id("student");
    const reference = `EOI-${new Date(now).getFullYear()}-${token(5).toUpperCase()}`;
    const record = { id: eoiId, reference, status: "submitted", contactId, studentId, values, submittedAt, networkFingerprint: fingerprint, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
    const snapshot = await artifacts.storeEoiSnapshot({ eoiId, snapshot: record });
    record.snapshotFileId = snapshot.id;
    record.snapshotStorageProvider = snapshot.storageProvider || "legacy";
    record.snapshotStorageVersionId = snapshot.storageVersionId || "";
    const message = withOpeningNotice(eoiAcknowledgement({ firstName: values.eoi_first, studentName: `${values.eoi_student_first} ${values.eoi_student_last}`, reference }), definition.formVersion);
    const submittedAudit = createAuditEvent({ workflow: "eoi", recordId: eoiId, type: "eoi.submitted", at: submittedAt, actorId: contactId });
    const contactAudit = createAuditEvent({ workflow: "operations", recordId: eoiId, type: "eoi.contact_registered", at: submittedAt, actorId: contactId });
    const operations = [
      sheetOperation("eoi", "EOIs", mapEoiRow(record), ["eoi_id"]),
      auditSheetOperation(submittedAudit),
      sheetOperation("operations", "Contacts", { contact_id: contactId, email: values.eoi_email, first_name: values.eoi_first, last_name: values.eoi_last, mobile_phone: values.eoi_mobile, source: "eoi", created_at: submittedAt, updated_at: submittedAt, schema_version: SCHEMA_VERSION }, ["contact_id"]),
      sheetOperation("operations", "Students", { student_id: studentId, first_name: values.eoi_student_first, last_name: values.eoi_student_last, date_of_birth: values.eoi_dob, source: "eoi", created_at: submittedAt, updated_at: submittedAt, schema_version: SCHEMA_VERSION }, ["student_id"]),
      auditSheetOperation(contactAudit),
      emailEvent({ messageType: "eoi_acknowledgement", workflow: "eoi", recordId: eoiId, recipientEmail: values.eoi_email, at: submittedAt })
    ];
    const result = { eoiId, reference, status: "submitted" };
    idempotency.result = result;
    try {
      const persisted = await store.createEoi(record, [emailOutbox({ to: values.eoi_email, ...message, tags: { workflow: "eoi", message_type: "acknowledgement", record_id: eoiId } }, now), ...operations.map(operation => sheetOutbox(operation, now))], [submittedAudit, contactAudit], idempotency);
      if (persisted?.deduplicated) {
        await removeArtifact(snapshot, "eoi_duplicate");
        return persisted.result;
      }
    } catch (error) {
      await removeArtifact(snapshot, "eoi_transaction_failed");
      throw error;
    }
    await dispatchOutbox(20);
    return result;
  }

  async function requestApplicationCode(event) {
    const body = parseBody(event, 20_000);
    const rawInvite = safeText(body.invitationToken, 1000);
    const email = normalizeEmail(body.email);
    const inviteHash = sha256(rawInvite);
    const invitation = await store.getInvitation(inviteHash);
    const fingerprint = networkFingerprint(event);
    for (const [key, limit, seconds] of [[`otp-cooldown:${inviteHash}:${sha256(email)}`, 1, 30], [`otp-invite:${inviteHash}`, 5, 1800], [`otp-email:${sha256(email)}`, 5, 1800], [`otp-network:${fingerprint}`, APPLICATION_OTP_NETWORK_HALF_HOURLY_LIMIT, 1800]]) {
      if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another verification code.");
    }
    const valid = activeInvitationAccess(invitation, clock()) && invitation.recipientEmail === email;
    const challengeId = id("challenge");
    if (valid) {
      const verificationCode = code();
      const challenge = { id: challengeId, purpose: "application_access", subjectHash: inviteHash, email, applicationId: invitation.applicationId, invitationId: invitation.id, codeHmac: hmac(otpSecret, `${challengeId}:${verificationCode}`), attempts: 0, maxAttempts: 5, createdAt: clock(), expiresAt: clock() + 600_000, ttl: Math.floor((clock() + 86400_000) / 1000) };
      await store.putChallenge(challenge);
      const sent = await mailer.send({ to: email, ...applicationOtp({ code: verificationCode }), tags: { workflow: "application", message_type: "otp", record_id: invitation.applicationId } });
      await enqueueSheet(sheetOperation("operations", "Email Events", { email_event_id: id("mail"), occurred_at: nowIso(), message_type: "application_otp", workflow: "application", record_id: invitation.applicationId, recipient_email: email, ses_message_id: sent.messageId, delivery_status: "sent_to_ses", schema_version: SCHEMA_VERSION }, ["email_event_id"]));
    }
    return { challengeId, expiresInSeconds: 600, resendAfterSeconds: 30, message: "If the invitation and email address match, a verification code has been sent." };
  }

  async function verifyApplicationCode(event) {
    const body = parseBody(event, 20_000);
    const rawInvite = safeText(body.invitationToken, 1000);
    const inviteHash = sha256(rawInvite);
    const challengeId = safeText(body.challengeId, 200);
    const challenge = await store.getChallenge(challengeId);
    const invitation = await store.getInvitation(inviteHash);
    if (!challenge || challenge.subjectHash !== inviteHash || challenge.purpose !== "application_access" || !activeInvitationAccess(invitation, clock())) throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code.");
    const consumed = await store.consumeChallenge(challengeId, hmac(otpSecret, `${challengeId}:${safeText(body.code, 12)}`), clock());
    if (!consumed) { await store.failChallenge(challengeId); throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code."); }
    let app = await store.getApplication(invitation.applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application attached to this invitation was not found.");
    app = await upgradeEditableApplication(app);
    const definition = requireRecordDefinition(app, "application");
    await ensureDefinition(store, "application", definition.formVersion);
    const rawFamilySession = token();
    const sessionCreatedAt = clock();
    const absoluteExpiresAt = sessionCreatedAt + APPLICATION_SESSION_ABSOLUTE_MS;
    const sessionBase = { invitationId: invitation.id, email: challenge.email, createdAt: sessionCreatedAt, lastActivityAt: sessionCreatedAt, expiresAt: sessionCreatedAt + APPLICATION_SESSION_IDLE_MS, absoluteExpiresAt, ttl: Math.floor((absoluteExpiresAt + 86400_000) / 1000) };
    await store.putSession({ ...sessionBase, tokenHash: sha256(rawFamilySession), scope: "application_family" });
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: invitation.id, type: "application.email_verified", at: nowIso(), actorId: app.contactId, stage: "gateway" }));
    return { familySessionToken: rawFamilySession, expiresInSeconds: APPLICATION_SESSION_IDLE_MS / 1000, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000, absoluteTimeoutSeconds: APPLICATION_SESSION_ABSOLUTE_MS / 1000, context: applicationContext(app), family: await familyApplicationContext(invitation) };
  }

  function applicationContext(app) {
    return { applicationId: app.id, invitationId: app.invitationId, sourceEoiId: app.sourceEoiId || null, recipientEmail: app.recipientEmail, status: app.status, revision: app.revision, screen: Number(app.screen || 0), currentStage: app.currentStage || "gateway", percentComplete: Number(app.percentComplete || 0), values: app.values || {}, guardianCount: app.guardianCount || 1, emergencyCount: app.emergencyCount || 2, documents: Object.values(app.documents || {}).flat().map(document => ({ category: document.category, documentId: document.documentId, fileName: document.fileName, size: document.size })), studentName: [app.values.student_first, app.values.student_last].filter(Boolean).join(" "), updatedAt: app.updatedAt, addressAutocomplete: googleMapsBrowserApiKey ? { enabled: true, provider: "google_places", apiKey: googleMapsBrowserApiKey, region: "AU" } : { enabled: false, provider: "manual" }, ...recordFormReference(app, "application") };
  }

  function migrateEditableValues(values, fromFormVersion, toFormVersion) {
    const next = { ...(values || {}) };
    const normalized = [];
    if (!formReleaseAtLeast(fromFormVersion, 14) && formReleaseAtLeast(toFormVersion, 14)) {
      if (next.reports_attached === "No") {
        next.reports_attached = "N/A";
        normalized.push("reports_attached");
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(next.medicare_expiry || "")) {
        next.medicare_expiry = next.medicare_expiry.slice(0, 7);
        normalized.push("medicare_expiry");
      }
      if (next.future_sibling_count === "7+") {
        next.future_sibling_count = "7";
        normalized.push("future_sibling_count");
      }
    }
    return { values: next, normalized };
  }

  async function upgradeEditableApplication(app) {
    // Opening an existing invitation must never adopt a new intake contract.
    // Retain the previous production upgrade path only for older unplaced drafts.
    const previousVersion = "rosewood-application-2026.38";
    if (!app || app.values?.entry_year || !["invited", "in_progress"].includes(app.status || "invited") ||
        formReleaseAtLeast(app.formVersion, 38)) return app;
    const definition = await ensureDefinition(store, "application", previousVersion);
    const updatedAt = nowIso();
    const migration = migrateEditableValues(app.values, app.formVersion, definition.formVersion);
    const next = { ...app, values: migration.values, revision: Number(app.revision || 0) + 1, updatedAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
    const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.form_definition_upgraded", at: updatedAt, actorType: "system", actorId: "form-version-service", stage: app.currentStage || "gateway", details: { fromFormVersion: app.formVersion || "legacy", toFormVersion: definition.formVersion, answersPreserved: true, normalizedFields: migration.normalized } });
    const operations = [
      sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
      sheetOperation("operations", "Progress", { application_id: app.id, current_stage: app.currentStage || "gateway", status: app.status || "invited", revision: next.revision, last_saved_at: updatedAt, last_activity_at: updatedAt, percent_complete: Number(app.percentComplete || 0), ...projectionVersion(next, "application") }, ["application_id"]),
      auditSheetOperation(audit)
    ];
    return store.upgradeApplicationDefinition({ application: next, expectedRevision: app.revision || 0, expectedFormVersion: app.formVersion, revisionRecord: applicationRevision(next, { kind: "form_definition_upgraded", values: next.values, savedAt: updatedAt, changed: changedFields(app.values, next.values) }), outboxEvents: operations.map(operation => sheetOutbox(operation, clock())), auditEvents: [audit] });
  }

  function familyApplicationSummary(app) {
    return { applicationId: app.id, studentName: [app.values?.student_first, app.values?.student_last].filter(Boolean).join(" "), status: app.status || "invited", sourceEoiId: app.sourceEoiId || null, updatedAt: app.updatedAt || app.createdAt, editable: ["invited", "in_progress"].includes(app.status || "invited") };
  }

  async function familyApplicationContext(invitation) {
    const applications = await getInvitationApplications(store, invitation);
    const primary = applications.find(app => app.id === invitation.applicationId) || applications[0];
    const firstName = invitation.firstName || primary?.values?.app_guardian_0_first || "";
    const lastName = invitation.lastName || primary?.values?.app_guardian_0_last || "";
    return { invitationId: invitation.id, recipientEmail: invitation.recipientEmail, parentGuardianName: [firstName, lastName].filter(Boolean).join(" "), applications: applications.map(familyApplicationSummary) };
  }

  async function requireFamilyInvitation(event) {
    const session = await requireSession(event, "application_family");
    const invitation = await store.getInvitationById(session.invitationId);
    if (!invitation || invitation.recipientEmail !== session.email) throw appError(401, "SESSION_EXPIRED", "Your secure family session is no longer valid. Verify your email address again.");
    return { session, invitation };
  }

  async function getFamilyContext(event) {
    const { invitation, session } = await requireFamilyInvitation(event);
    const family = await familyApplicationContext(invitation);
    if (env.ENROLMENT_OFFERS_ENABLED === "true") family.portal = await familyPortal.context(event);
    if (session.portalAnchor) {
      const permitted = new Set((family.portal?.children || []).filter(child => child.applicationAction).map(child => child.applicationId));
      family.applications = family.applications.filter(child => permitted.has(child.applicationId));
    }
    return { family, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000 };
  }

  async function issueApplicationSession(invitation, application, email, sourceSession) {
    if (sourceSession?.portalAnchor && !portalApplicationAllowed(application, email)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application is not available through your verified access.");
    const rawSession = token();
    const createdAt = clock();
    const absoluteExpiresAt = sourceSession?.portalAnchor ? sourceSession.absoluteExpiresAt : createdAt + APPLICATION_SESSION_ABSOLUTE_MS;
    await store.putSession({ tokenHash: sha256(rawSession), scope: "application", applicationId: application.id, invitationId: invitation.id, email, createdAt, lastActivityAt: createdAt, expiresAt: Math.min(createdAt + APPLICATION_SESSION_IDLE_MS, absoluteExpiresAt), absoluteExpiresAt, ...(sourceSession?.portalAnchor ? { portalAnchor: sourceSession.portalAnchor } : {}), ttl: Math.floor((absoluteExpiresAt + 86400_000) / 1000) });
    return rawSession;
  }

  async function issueStatusSession(invitation, application, email, sourceSession) {
    if (sourceSession?.portalAnchor && !portalApplicationAllowed(application, email)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application is not available through your verified access.");
    const rawSession = token();
    const createdAt = clock();
    const absoluteExpiresAt = sourceSession?.portalAnchor ? sourceSession.absoluteExpiresAt : createdAt + APPLICATION_SESSION_ABSOLUTE_MS;
    await store.putSession({ tokenHash: sha256(rawSession), scope: "application_status", applicationId: application.id, invitationId: invitation.id, email, applicantContactId: application.contactId, createdAt, lastActivityAt: createdAt, expiresAt: Math.min(createdAt + APPLICATION_SESSION_IDLE_MS, absoluteExpiresAt), absoluteExpiresAt, ...(sourceSession?.portalAnchor ? { portalAnchor: sourceSession.portalAnchor } : {}), ttl: Math.floor((absoluteExpiresAt + 86400_000) / 1000) });
    return rawSession;
  }

  async function selectFamilyApplication(event) {
    const { session, invitation } = await requireFamilyInvitation(event);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    if (!invitationApplicationIds(invitation).includes(applicationId)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application does not belong to the verified family invitation.");
    let application = await store.getApplication(applicationId);
    if (!application || application.invitationId !== invitation.id) throw appError(404, "APPLICATION_NOT_FOUND", "The selected application was not found.");
    if (session.portalAnchor && !portalApplicationAllowed(application, session.email)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application is not available through your verified access.");
    if (!["invited", "in_progress"].includes(application.status || "invited")) throw appError(409, "APPLICATION_NOT_EDITABLE", "This child application has already been submitted and cannot be reopened.");
    application = await upgradeEditableApplication(application);
    const definition = requireRecordDefinition(application, "application", body);
    await ensureDefinition(store, "application", definition.formVersion);
    const sessionToken = await issueApplicationSession(invitation, application, session.email, session);
    await recordAudit(createAuditEvent({ workflow: "application", recordId: application.id, invitationId: invitation.id, type: "application.selected", at: nowIso(), actorId: application.contactId, stage: "selector" }));
    return { sessionToken, ...(session.portalAnchor ? { absoluteExpiresAt: session.absoluteExpiresAt } : {}), expiresInSeconds: APPLICATION_SESSION_IDLE_MS / 1000, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000, absoluteTimeoutSeconds: APPLICATION_SESSION_ABSOLUTE_MS / 1000, context: applicationContext(application) };
  }

  async function selectApplicationStatus(event) {
    const { session, invitation } = await requireFamilyInvitation(event);
    const body = parseBody(event, 20_000);
    const applicationId = safeText(body.applicationId, 200);
    if (!invitationApplicationIds(invitation).includes(applicationId)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application does not belong to the verified family invitation.");
    const application = await store.getApplication(applicationId);
    if (!application || application.invitationId !== invitation.id) throw appError(404, "APPLICATION_NOT_FOUND", "The selected application was not found.");
    if (session.portalAnchor && !portalApplicationAllowed(application, session.email)) throw appError(403, "APPLICATION_ACCESS_DENIED", "This application is not available through your verified access.");
    if (["invited", "in_progress"].includes(application.status || "invited")) throw appError(409, "APPLICATION_NOT_SUBMITTED", "This application is still editable. Open it from the family application list.");
    const sessionToken = await issueStatusSession(invitation, application, session.email, session);
    await recordAudit(createAuditEvent({ workflow: "application", recordId: application.id, invitationId: invitation.id, type: "application.status_viewed", at: nowIso(), actorId: application.contactId, stage: "status" }));
    return { sessionToken, ...(session.portalAnchor ? { absoluteExpiresAt: session.absoluteExpiresAt } : {}), expiresInSeconds: APPLICATION_SESSION_IDLE_MS / 1000, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000, absoluteTimeoutSeconds: APPLICATION_SESSION_ABSOLUTE_MS / 1000, status: statusContext(application) };
  }

  async function getApplicationStatus(event) {
    const session = await requireSession(event, "application_status");
    const app = await store.getApplication(session.applicationId);
    if (!app || app.invitationId !== session.invitationId || app.contactId !== session.applicantContactId) throw appError(403, "APPLICATION_ACCESS_DENIED", "This status record is not available to this session.");
    return statusContext(app);
  }

  function operationIdempotency(event, operation, applicationId, guardianId) {
    const value = safeText(headers(event)["idempotency-key"], 200);
    if (!value) throw appError(422, "IDEMPOTENCY_KEY_REQUIRED", "Refresh the page and try this action again.");
    const keyHash = sha256(`${operation}:${applicationId}:${guardianId}:${value}`);
    return { keyHash, operation, createdAt: nowIso(), ttl: Math.floor((clock() + 86400_000) / 1000) };
  }

  async function replacePendingSignatureRequest({ event, app, control, correctedEmail = "", actorType = "family", actorId, operation }) {
    if (!pendingElectronicControl(control)) throw appError(409, "SIGNATURE_REQUEST_UNAVAILABLE", "This signature request cannot be changed.");
    const idempotency = operationIdempotency(event, operation, app.id, control.guardianId);
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;
    const email = correctedEmail ? normalizeEmail(correctedEmail) : control.currentEmail;
    if (!/^\S+@\S+\.\S+$/.test(email)) throw appError(422, "INVALID_EMAIL", "Enter a valid corrected email address.");
    const now = clock();
    const changedAt = iso(now);
    const rawTask = token();
    const taskHash = sha256(rawTask);
    const nextGeneration = Number(control.requestGeneration || 1) + 1;
    const previousEmails = correctedEmail && email !== control.currentEmail
      ? [...(control.previousEmails || []), { email: control.currentEmail, changedAt, requestedBy: actorId, actorType }]
      : [...(control.previousEmails || [])];
    const nextControl = { ...control, currentEmail: email, previousEmails, taskTokenHash: taskHash, requestGeneration: nextGeneration, requestGenerated: true, requestSent: false, requestStatus: "pending", requestCreatedAt: changedAt, requestSentAt: "", openedAt: "", emailVerifiedAt: "", previousLinkRevokedAt: changedAt, emailCorrectedAt: correctedEmail ? changedAt : control.emailCorrectedAt || "", emailCorrectionRequestedBy: correctedEmail ? actorId : control.emailCorrectionRequestedBy || "" };
    const signerControls = app.signerControls.map(item => item.guardianId === control.guardianId ? nextControl : item);
    const next = { ...app, signerControls, signatureControlRevision: Number(app.signatureControlRevision || 0) + 1, status: "pending_signatures", updatedAt: changedAt };
    const task = { tokenHash: taskHash, applicationId: app.id, guardianId: control.guardianId, guardianIndex: control.guardianIndex, email, status: "invited", requestStatus: "pending", requestGenerated: true, requestSent: false, generation: nextGeneration, revision: app.revision, revisionHash: app.revisionHash, createdAt: now, expiresAt: now + 14 * 86400_000, ttl: Math.floor((now + 30 * 86400_000) / 1000) };
    const signingUrl = `${signingPageUrl}?task=${encodeURIComponent(rawTask)}`;
    const message = { to: email, ...withOpeningNotice(signatureInvitation({ firstName: app.values[`app_guardian_${control.guardianIndex}_first`], signingUrl }), app.formVersion), tags: { workflow: "application", message_type: operation === "signature_email_corrected" ? "signature_email_corrected" : "signature_invitation_resent", record_id: app.id }, _tracking: { kind: "signature_request", applicationId: app.id, guardianId: control.guardianId, guardianIndex: control.guardianIndex, taskTokenHash: taskHash } };
    const result = { applicationId: app.id, guardianId: control.guardianId, status: statusContext(next), message: correctedEmail ? "The previous signing link was cancelled and a new request was sent to the corrected email address." : "A new signing link was sent. The previous link no longer works." };
    idempotency.result = result;
    const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: `application.${operation}`, at: changedAt, actorType, actorId, stage: "guardian_signatures", details: { guardianId: control.guardianId, previousEmail: maskEmail(control.currentEmail), currentEmail: maskEmail(email), previousTaskRevoked: true, requestGeneration: nextGeneration } });
    const operations = [
      sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
      sheetOperation("application", "Guardians", guardianRow(next, splitApplication(app.values, app.id, app.guardianCount, app.emergencyCount || 2).guardians[control.guardianIndex], control.guardianIndex, "pending"), ["application_id", "guardian_id"]),
      auditSheetOperation(audit),
      emailEvent({ messageType: operation, workflow: "application", recordId: app.id, recipientEmail: email, at: changedAt })
    ];
    try {
      await store.replaceSignatureRequest({ applicationId: app.id, expectedControlRevision: app.signatureControlRevision || 0, previousTaskTokenHash: control.taskTokenHash, application: next, nextTask: task, idempotency, outboxEvents: [emailOutbox(message, now), ...operations.map(item => sheetOutbox(item, now))], auditEvents: [audit] });
    } catch (error) {
      const duplicate = await store.getIdempotency?.(idempotency.keyHash);
      if (duplicate?.result) return duplicate.result;
      throw error;
    }
    const revoked = await store.revokeSigningArtifacts?.(control.taskTokenHash, changedAt, operation) || { challenges: 0, sessions: 0 };
    await recordAudit(createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.signature_security_artifacts_revoked", at: nowIso(), actorType, actorId, stage: "guardian_signatures", details: { guardianId: control.guardianId, challengesRevoked: revoked.challenges, sessionsRevoked: revoked.sessions } }));
    await dispatchOutbox(50);
    return result;
  }

  async function resendSignatureRequest(event) {
    const session = await requireSession(event, "application_status");
    const body = parseBody(event, 20_000);
    const app = await store.getApplication(session.applicationId);
    const control = app && signerControl(app, safeText(body.guardianId, 200));
    if (!app || app.contactId !== session.applicantContactId || !control) throw appError(403, "APPLICATION_ACCESS_DENIED", "This signature request is not available to this session.");
    const idempotency = operationIdempotency(event, "signature_request_resent", app.id, control.guardianId);
    const previous = await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;
    for (const [key, limit, seconds] of [[`signature-resend-cooldown:${app.id}:${control.guardianId}`, 1, 60], [`signature-resend-day:${app.id}:${control.guardianId}`, 5, 86400]]) if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "SIGNATURE_RESEND_RATE_LIMIT", "Please wait before sending another signature request.");
    return replacePendingSignatureRequest({ event, app, control, actorId: session.email, operation: "signature_request_resent" });
  }

  async function requestCorrectionCode(event) {
    const session = await requireSession(event, "application_status");
    const body = parseBody(event, 20_000);
    const app = await store.getApplication(session.applicationId);
    const control = app && signerControl(app, safeText(body.guardianId, 200));
    if (!app || app.contactId !== session.applicantContactId || !control || !pendingElectronicControl(control)) throw appError(409, "SIGNATURE_REQUEST_UNAVAILABLE", "This signer email cannot be corrected.");
    for (const [key, limit, seconds] of [[`correction-otp-cooldown:${app.id}:${control.guardianId}`, 1, 30], [`correction-otp-day:${app.id}:${control.guardianId}`, 5, 86400]]) if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another verification code.");
    const challengeId = id("challenge");
    const verificationCode = code();
    await store.putChallenge({ id: challengeId, purpose: "signature_email_correction", subjectHash: sha256(`${app.id}:${control.guardianId}:${session.email}`), email: session.email, applicationId: app.id, guardianId: control.guardianId, requestGeneration: control.requestGeneration, codeHmac: hmac(otpSecret, `${challengeId}:${verificationCode}`), attempts: 0, maxAttempts: 5, createdAt: clock(), expiresAt: clock() + 600_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
    await mailer.send({ to: session.email, ...applicationOtp({ code: verificationCode }), tags: { workflow: "application", message_type: "signature_email_correction_otp", record_id: app.id } });
    return { challengeId, expiresInSeconds: 600, resendAfterSeconds: 30, message: "A verification code has been sent to your verified application email address." };
  }

  async function verifyCorrectionCode(event) {
    const statusSession = await requireSession(event, "application_status");
    const body = parseBody(event, 20_000);
    const challenge = await store.getChallenge(safeText(body.challengeId, 200));
    const app = await store.getApplication(statusSession.applicationId);
    const control = app && signerControl(app, safeText(body.guardianId, 200));
    if (!challenge || challenge.purpose !== "signature_email_correction" || challenge.applicationId !== app?.id || challenge.guardianId !== control?.guardianId || challenge.email !== statusSession.email || challenge.requestGeneration !== control.requestGeneration || !pendingElectronicControl(control)) throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code.");
    const consumed = await store.consumeChallenge(challenge.id, hmac(otpSecret, `${challenge.id}:${safeText(body.code, 12)}`), clock());
    if (!consumed) { await store.failChallenge(challenge.id); throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code."); }
    const rawSession = token();
    await store.putSession({ tokenHash: sha256(rawSession), scope: "signature_email_correction", applicationId: app.id, invitationId: app.invitationId, applicantContactId: app.contactId, guardianId: control.guardianId, email: statusSession.email, requestGeneration: control.requestGeneration, createdAt: clock(), expiresAt: clock() + 10 * 60_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
    return { correctionSessionToken: rawSession, expiresInSeconds: 600 };
  }

  async function confirmSignerEmailCorrection(event) {
    const session = await requireSession(event, "signature_email_correction");
    const body = parseBody(event, 20_000);
    if (body.confirmed !== true) throw appError(422, "CORRECTION_CONFIRMATION_REQUIRED", "Confirm that the current signing link will be cancelled and replaced.");
    const first = normalizeEmail(body.email);
    const second = normalizeEmail(body.emailConfirmation);
    if (!first || first !== second) throw appError(422, "EMAIL_CONFIRMATION_MISMATCH", "Enter the corrected email address twice and make sure both entries match.");
    const app = await store.getApplication(session.applicationId);
    const control = app && signerControl(app, session.guardianId);
    const idempotency = app && control ? operationIdempotency(event, "signature_email_corrected", app.id, control.guardianId) : null;
    const previous = idempotency && await store.getIdempotency?.(idempotency.keyHash);
    if (previous?.result) return previous.result;
    if (!app || app.contactId !== session.applicantContactId || !control || control.requestGeneration !== session.requestGeneration) throw appError(409, "SIGNATURE_REQUEST_UNAVAILABLE", "The signature request changed after verification. Return to the status page and try again.");
    if (first === control.currentEmail) throw appError(422, "EMAIL_UNCHANGED", "The corrected email matches the current address. Use Resend signature request instead.");
    if (!await store.checkRateLimit(`signature-correction-day:${app.id}:${control.guardianId}`, 3, 86400)) throw appError(429, "SIGNATURE_CORRECTION_RATE_LIMIT", "The correction limit has been reached. Contact Rosewood College for help.");
    return replacePendingSignatureRequest({ event, app, control, correctedEmail: first, actorId: session.email, operation: "signature_email_corrected" });
  }

  async function startFamilyApplication(event) {
    const { session, invitation } = await requireFamilyInvitation(event);
    const body = parseBody(event, 20_000);
    const studentFirstName = safeText(body.studentFirstName, 120);
    const studentLastName = safeText(body.studentLastName, 120);
    if (!studentFirstName || !studentLastName) throw appError(422, "STUDENT_NAME_REQUIRED", "Enter the student's first and last name.");
    const applications = await getInvitationApplications(store, invitation);
    const blank = applications.find(app => ["invited", "in_progress"].includes(app.status) && !familyApplicationSummary(app).studentName && !app.values?.entry_year);
    if (applications.length >= MAX_FAMILY_APPLICATIONS && !blank) throw appError(422, "FAMILY_APPLICATION_LIMIT", `A family invitation can contain no more than ${MAX_FAMILY_APPLICATIONS} child applications.`);
    const createdAt = nowIso();
    let application;
    if (blank) {
      requireRecordDefinition(blank, "application", body);
      const definition = currentFormDefinition("application");
      await ensureDefinition(store, "application", definition.formVersion);
      const values = { ...(blank.values || {}), student_first: studentFirstName, student_last: studentLastName };
      const next = { ...blank, values, status: "in_progress", revision: Number(blank.revision) + 1, currentStage: "student", percentComplete: 0, updatedAt: createdAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
      const audit = createAuditEvent({ workflow: "application", recordId: blank.id, invitationId: invitation.id, type: "application.student_started", at: createdAt, actorId: blank.contactId, stage: "selector", details: { revision: next.revision } });
      const operations = [
        sheetOperation("operations", "Students", { student_id: blank.studentId, first_name: studentFirstName, last_name: studentLastName, date_of_birth: "", source: "family_entry", created_at: blank.createdAt, updated_at: createdAt, schema_version: SCHEMA_VERSION }, ["student_id"]),
        sheetOperation("operations", "Progress", { application_id: blank.id, current_stage: "student", status: "in_progress", revision: next.revision, last_saved_at: createdAt, last_activity_at: createdAt, percent_complete: 0, ...projectionVersion(next, "application") }, ["application_id"]),
        sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
        auditSheetOperation(audit)
      ];
      application = await store.saveDraft({ applicationId: blank.id, expectedRevision: blank.revision, values, screen: 2, stage: "student", percentComplete: 0, guardianCount: blank.guardianCount || 2, emergencyCount: blank.emergencyCount || 2, savedAt: createdAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion, revisionRecord: applicationRevision(next, { kind: "student_started", values, savedAt: createdAt, changed: changedFields(blank.values, values) }), outboxEvents: operations.map(operation => sheetOutbox(operation, clock())), auditEvents: [audit] });
    } else {
      const source = applications.find(app => app.id === invitation.applicationId) || applications[0];
      const definition = await ensureDefinition(store, "application", currentFormDefinition("application").formVersion);
      const guardianValues = Object.fromEntries(Object.entries(source?.values || {}).filter(([key]) => key.startsWith("app_guardian_0_")));
      const applicationId = id("app");
      const studentId = id("student");
      const values = { ...guardianValues, app_guardian_0_first: invitation.firstName || guardianValues.app_guardian_0_first || "", app_guardian_0_last: invitation.lastName || guardianValues.app_guardian_0_last || "", app_guardian_0_email: invitation.recipientEmail, student_first: studentFirstName, student_last: studentLastName };
      application = { id: applicationId, invitationId: invitation.id, sourceEoiId: "", contactId: invitation.contactId, studentId, recipientEmail: invitation.recipientEmail, status: "in_progress", revision: 0, values, guardianCount: 2, emergencyCount: 2, documents: {}, signatures: [], guardianIds: [id("guardian"), id("guardian")], currentStage: "student", percentComplete: 0, createdAt, updatedAt: createdAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
      const expectedFamilyRevision = Number(invitation.familyRevision || 0);
      const nextInvitation = { ...invitation, applicationIds: [...invitationApplicationIds(invitation), applicationId], familyRevision: expectedFamilyRevision + 1 };
      const audit = createAuditEvent({ workflow: "application", recordId: applicationId, invitationId: invitation.id, type: "application.child_added", at: createdAt, actorId: invitation.contactId, stage: "selector", details: { familyApplicationCount: nextInvitation.applicationIds.length } });
      const operations = [
        sheetOperation("operations", "Students", { student_id: studentId, first_name: studentFirstName, last_name: studentLastName, date_of_birth: "", source: "family_entry", created_at: createdAt, updated_at: createdAt, schema_version: SCHEMA_VERSION }, ["student_id"]),
        sheetOperation("operations", "Application Invitations", { invitation_id: invitation.id, application_id: invitation.applicationId, application_ids_json: nextInvitation.applicationIds, recipient_contact_id: invitation.contactId, recipient_email: invitation.recipientEmail, student_id: invitation.studentId, source_eoi_id: invitation.sourceEoiId || "", status: invitation.status, created_at: invitation.createdAt, expires_at: invitationExpiryIso(invitation), first_sent_at: invitation.firstSentAt, last_sent_at: invitation.lastSentAt, send_count: invitation.sendCount, ...projectionVersion(application, "application") }, ["invitation_id"]),
        sheetOperation("operations", "Progress", { application_id: applicationId, current_stage: "student", status: "in_progress", revision: 0, last_activity_at: createdAt, percent_complete: 0, ...projectionVersion(application, "application") }, ["application_id"]),
        sheetOperation("application", "Applications", mapApplicationRow(application), ["application_id"]),
        auditSheetOperation(audit)
      ];
      await store.addApplicationToInvitation({ invitation: nextInvitation, expectedFamilyRevision, application, revisionRecord: applicationRevision(application, { kind: "created", values, savedAt: createdAt, changed: Object.keys(values).sort() }), outboxEvents: operations.map(operation => sheetOutbox(operation, clock())), auditEvents: [audit] });
    }
    const sessionToken = await issueApplicationSession(invitation, application, session.email, session);
    return { sessionToken, ...(session.portalAnchor ? { absoluteExpiresAt: session.absoluteExpiresAt } : {}), expiresInSeconds: APPLICATION_SESSION_IDLE_MS / 1000, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000, absoluteTimeoutSeconds: APPLICATION_SESSION_ABSOLUTE_MS / 1000, context: applicationContext(application), family: await familyApplicationContext(await store.getInvitationById(invitation.id)) };
  }

  async function getContext(event) {
    const session = await requireSession(event);
    let app = await store.getApplication(session.applicationId);
    if (!app) throw appError(404, "APPLICATION_NOT_FOUND", "The application was not found.");
    app = await upgradeEditableApplication(app);
    const definition = requireRecordDefinition(app, "application");
    await ensureDefinition(store, "application", definition.formVersion);
    return applicationContext(app);
  }

  async function saveDraft(event) {
    const session = await requireSession(event);
    const body = parseBody(event);
    const current = await store.getApplication(session.applicationId);
    if (!current || !["invited", "in_progress"].includes(current.status || "invited")) throw appError(409, "APPLICATION_NOT_EDITABLE", "This application is no longer editable.");
    if (Number(body.expectedRevision) !== Number(current.revision)) throw appError(409, "REVISION_CONFLICT", "The application changed before this save. Refresh and review the latest saved information.");
    const definition = requireRecordDefinition(current, "application", body);
    await ensureDefinition(store, "application", definition.formVersion);
    const incomingValues = applicationValidator(definition).sanitize(body.values);
    const values = { ...(current.values || {}), ...incomingValues };
    // Only an actual saved placement can retain a closed year. Never trust a
    // client-supplied version or a sibling's year as evidence of that placement.
    if (definition.contract.entryPolicy || !current.values?.entry_year) {
      const missing = entryErrors(incomingValues, "application", new Date(clock()));
      if (missing.length) throw appError(422, "VALIDATION_ERROR", "Check the date of birth and select an entry year from 2028 to 2047 and a level from Prep to Year 6.", { missing });
    } else if (previousIntake(current.values.entry_year)) {
      if (values.entry_year !== current.values.entry_year || (current.values.entry_level && values.entry_level !== current.values.entry_level) || (!current.values.entry_level && values.entry_level && !ENTRY_POLICY.levels.includes(values.entry_level))) {
        throw appError(409, "HISTORICAL_ENTRY", "The recorded placement is unchanged. Contact the College to discuss a different intake or year level.");
      }
    } else if (values.entry_level && values.entry_level !== current.values.entry_level && !ENTRY_POLICY.levels.includes(values.entry_level)) {
      throw appError(422, "VALIDATION_ERROR", "Select Prep or Year 1 to Year 6.", { missing: ["entry_level:invalid"] });
    } else if (values.entry_year !== current.values.entry_year && values.entry_year && !entryYearAllowed(values.entry_year)) {
      throw appError(422, "VALIDATION_ERROR", "Select an available entry year.", { missing: ["entry_year:invalid"] });
    }
    const guardianCount = Math.max(1, Math.min(6, Number(body.guardianCount || 1)));
    const emergencyCount = Math.max(2, Math.min(6, Number(body.emergencyCount || 2)));
    const saveMode = ["autosave", "navigation", "save_and_close", "submission"].includes(body.saveMode) ? body.saveMode : "navigation";
    const savedAt = nowIso();
    const nextRevision = Number(body.expectedRevision) + 1;
    const changed = changedFields(current.values, values);
    const audit = createAuditEvent({ workflow: "application", recordId: session.applicationId, invitationId: session.invitationId, type: saveMode === "autosave" ? "application.draft_autosaved" : "application.draft_saved", at: savedAt, actorId: session.email, stage: safeText(body.stage, 80), details: { revision: nextRevision, saveMode } });
    const operations = [
      sheetOperation("operations", "Progress", { application_id: session.applicationId, current_stage: safeText(body.stage, 80), status: "in_progress", revision: nextRevision, last_saved_at: savedAt, last_activity_at: savedAt, percent_complete: Math.max(0, Math.min(100, Number(body.percentComplete || 0))), schema_version: definition.schemaVersion, form_version: definition.formVersion, form_definition_hash: definition.definitionHash }, ["application_id"]),
      auditSheetOperation(audit)
    ];
    const revisionApp = { ...current, revision: nextRevision, values, screen: Number(body.screen || 0), currentStage: safeText(body.stage, 80), percentComplete: Math.max(0, Math.min(100, Number(body.percentComplete || 0))), guardianCount, emergencyCount, updatedAt: savedAt, status: "in_progress", formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
    const app = await store.saveDraft({ applicationId: session.applicationId, expectedRevision: body.expectedRevision, values, screen: revisionApp.screen, stage: revisionApp.currentStage, percentComplete: revisionApp.percentComplete, guardianCount, emergencyCount, savedAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion, revisionRecord: applicationRevision(revisionApp, { kind: saveMode === "autosave" ? "draft_autosaved" : "draft_saved", values, savedAt, saveMode, changed }), outboxEvents: operations.map(operation => sheetOutbox(operation, clock())), auditEvents: [audit] });
    return applicationContext(app);
  }

  async function startUpload(event) {
    const session = await requireSession(event);
    const body = parseBody(event, 20_000);
    const category = safeText(body.category, 80);
    const mimeType = safeText(body.mimeType, 160).toLowerCase();
    const size = Number(body.size);
    const checksumSha256 = safeText(body.checksumSha256, 100);
    if (!DOCUMENT_CATEGORIES.includes(category) || !MIME_TYPES.has(mimeType) || !Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES || !/^[A-Za-z0-9+/]{43}=$/.test(checksumSha256)) throw appError(422, "INVALID_DOCUMENT", "This file type, document category, checksum or file size is not accepted.");
    const uploadId = id("upload");
    const result = await artifacts.createUpload({ uploadId, applicationId: session.applicationId, category, fileName: safeText(body.fileName, 220), mimeType, size, checksumSha256 });
    await store.putUpload(result.upload);
    return { uploadUrl: result.uploadUrl, uploadHeaders: result.uploadHeaders, documentId: result.documentId ?? uploadId, expiresInSeconds: 900 };
  }

  async function confirmUpload(event) {
    const session = await requireSession(event);
    const body = parseBody(event, 20_000);
    const category = safeText(body.category, 80);
    const documentId = safeText(body.documentId, 300);
    const googleDriveUpload = artifacts.storageProvider === "google_drive";
    const upload = googleDriveUpload ? null : await store.getUpload(documentId);
    if (!googleDriveUpload && (!upload || upload.applicationId !== session.applicationId || upload.category !== category || upload.expiresAt <= clock())) throw appError(422, "DOCUMENT_UPLOAD_EXPIRED", "This document upload has expired. Upload the file again.");
    const document = googleDriveUpload
      ? await artifacts.confirmUpload({ applicationId: session.applicationId, category, documentId })
      : await artifacts.confirmUpload(upload);
    document.id = document.documentId;
    const audit = createAuditEvent({ workflow: "application", recordId: session.applicationId, invitationId: session.invitationId, type: "application.document_uploaded", at: nowIso(), actorId: session.email, stage: "documents", details: { category, documentId: document.documentId, malwareScanStatus: document.malwareScanStatus } });
    try {
      await store.attachDocument({ applicationId: session.applicationId, document, uploadId: documentId, outboxEvents: [sheetOutbox(auditSheetOperation(audit), clock())], auditEvents: [audit] });
    } catch (error) {
      await removeArtifact(document, "document_attachment_failed");
      throw error;
    }
    return { document };
  }

  async function submitApplication(event) {
    const session = await requireSession(event);
    const body = parseBody(event);
    const app = await store.getApplication(session.applicationId);
    if (!app || !["invited", "in_progress"].includes(app.status)) throw appError(409, "APPLICATION_NOT_EDITABLE", "This application is no longer editable.");
    if (Number(body.expectedRevision) !== Number(app.revision)) throw appError(409, "REVISION_CONFLICT", "The application changed after review. Review the latest saved version before signing.");
    const definition = requireRecordDefinition(app, "application", body);
    await ensureDefinition(store, "application", definition.formVersion);
    const guardianCount = Math.max(1, Math.min(6, Number(app.guardianCount || 1)));
    const signedAt = nowIso();
    const serverSigningDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(signedAt));
    const submissionValues = formReleaseAtLeast(definition.formVersion, 7) ? { ...app.values, application_signature_date: serverSigningDate } : app.values;
    const values = applicationValidator(definition).validate(submissionValues, guardianCount, app.emergencyCount || 2, definition.formVersion, new Date(clock()));
    const additionalSignatureRecipients = additionalGuardianSignatureRecipients(values, guardianCount, definition.formVersion);
    if (!(app.documents?.birth_certificate || []).length) throw appError(422, "DOCUMENT_REQUIRED", "Upload the student's birth certificate before submitting.", { missing: ["birth_certificate"] });
    const unsafeDocuments = Object.values(app.documents || {}).flat().filter(document => document.malwareScanStatus !== "no_threats_found" && !(allowUnscannedGoogleDocuments && document.storageProvider === "google_drive"));
    if (unsafeDocuments.length) throw appError(422, "DOCUMENT_SCAN_REQUIRED", "Every uploaded document must pass its security check before the application can be submitted.");
    const bytes = signatureBytes(body.signatureDataUrl);
    const primaryGuardianId = app.guardianIds[0];
    const primarySignatureId = id("sig");
    const revisionHash = sha256(json({ values, documents: app.documents, revision: app.revision, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash }));
    const snapshotPayload = { applicationId: app.id, invitationId: app.invitationId, sourceEoiId: app.sourceEoiId || null, revision: app.revision, revisionHash, values, documents: app.documents, submittedAt: signedAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
    const storedArtifacts = await Promise.allSettled([artifacts.storeApplicationSnapshot({ applicationId: app.id, revision: app.revision, snapshot: snapshotPayload }), artifacts.storeSignature({ applicationId: app.id, guardianId: primaryGuardianId, signatureId: primarySignatureId, data: bytes })]);
    const [snapshotResult, signatureResult] = storedArtifacts;
    if (storedArtifacts.some(result => result.status === "rejected")) {
      await Promise.all(storedArtifacts.filter(result => result.status === "fulfilled").map(result => removeArtifact(result.value, "application_artifact_pair_failed")));
      throw storedArtifacts.find(result => result.status === "rejected").reason;
    }
    const snapshot = snapshotResult.value;
    const signatureFile = signatureResult.value;
    const primarySignature = { id: primarySignatureId, guardianId: primaryGuardianId, signerName: `${values.app_guardian_0_first} ${values.app_guardian_0_last}`.trim(), signerEmail: normalizeEmail(values.app_guardian_0_email), signedAt, revision: app.revision, revisionHash, fileId: signatureFile.id, storageProvider: signatureFile.storageProvider, storageVersionId: signatureFile.storageVersionId, networkFingerprint: networkFingerprint(event), ipAcknowledged: values.application_signature_ip, termsAcknowledged: values.application_signature_terms };
    const signerControls = guardianSignaturePlan(values, guardianCount, app.guardianIds, definition.formVersion);
    Object.assign(signerControls[0], { completedAt: signedAt, signedDocumentRevision: revisionHash });
    const signatureTasks = [];
    const taskEmails = [];
    for (const recipient of additionalSignatureRecipients) {
      const index = recipient.index;
      const guardianId = app.guardianIds[index] || id("guardian");
      app.guardianIds[index] = guardianId;
      const email = recipient.email;
      const rawTask = token();
      const taskHash = sha256(rawTask);
      const task = { tokenHash: taskHash, applicationId: app.id, guardianId, guardianIndex: index, email, status: "invited", requestStatus: "pending", requestGenerated: true, requestSent: false, generation: 1, revision: app.revision, revisionHash, createdAt: clock(), expiresAt: clock() + 14 * 86400_000, ttl: Math.floor((clock() + 30 * 86400_000) / 1000) };
      signatureTasks.push(task);
      Object.assign(signerControls[index], { taskTokenHash: taskHash, requestGenerated: true, requestStatus: "pending", requestGeneration: 1, requestCreatedAt: signedAt });
      const signingUrl = `${signingPageUrl}?task=${encodeURIComponent(rawTask)}`;
      taskEmails.push({ to: email, ...withOpeningNotice(signatureInvitation({ firstName: recipient.firstName, studentName: `${values.student_first} ${values.student_last}`, signingUrl }), app.formVersion), tags: { workflow: "application", message_type: "signature_invitation", record_id: app.id }, _tracking: { kind: "signature_request", applicationId: app.id, guardianId, guardianIndex: index, taskTokenHash: taskHash } });
    }
    const requiredSignatureCount = signerControls.filter(control => control.signatureRequired).length;
    const requiresStaffReview = signerControls.some(control => control.signatureStatus === "suppressed");
    const status = signatureTasks.length ? "pending_signatures" : requiresStaffReview ? "staff_review_required" : "submitted";
    const reference = `APP-${new Date(clock()).getFullYear()}-${token(5).toUpperCase()}`;
    const next = { ...app, values, status, reference, requiredSignatureCount, signatures: [primarySignature], signerControls, signatureControlRevision: 1, requiresStaffReview, oneSignatureExplanation: values.application_one_signature_reason || "", snapshotFileId: snapshot.id, snapshotStorageProvider: snapshot.storageProvider, snapshotStorageVersionId: snapshot.storageVersionId, revisionHash, submittedAt: signedAt, completedAt: status === "submitted" ? signedAt : "", updatedAt: signedAt, formVersion: definition.formVersion, formDefinitionHash: definition.definitionHash, schemaVersion: definition.schemaVersion };
    const { guardians, emergencyContacts } = splitApplication(values, app.id, guardianCount, app.emergencyCount || 2);
    const invitation = await store.getInvitationById(app.invitationId);
    const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.submitted", at: signedAt, actorId: session.email, stage: "signature", details: { reference, status, revision: app.revision } });
    const operations = [
      sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
      sheetOperation("application", "Student", studentRow(next, values), ["application_id"]),
      ...guardians.map((guardian, index) => sheetOperation("application", "Guardians", guardianRow(next, guardian, index, signerControls[index]?.signatureStatus || (index === 0 ? "complete" : "pending")), ["application_id", "guardian_id"])),
      ...emergencyContacts.map((contact, index) => sheetOperation("application", "Emergency Contacts", emergencyRow(next, contact, index), ["application_id", "emergency_contact_id"])),
      sheetOperation("application", "Conditions", conditionsRow(next, values), ["application_id"]),
      sheetOperation("application", "Signatures", { application_id: app.id, signature_id: primarySignature.id, guardian_id: primaryGuardianId, signer_name: primarySignature.signerName, signer_email: primarySignature.signerEmail, signature_status: "signed", signed_at: signedAt, revision: app.revision, revision_hash: revisionHash, signature_file_id: signatureFile.id, network_fingerprint: primarySignature.networkFingerprint, ip_recording_acknowledged: values.application_signature_ip, application_terms_acknowledged: values.application_signature_terms, one_signature_explanation: values.application_one_signature_reason, additional_information: values.application_additional_information, ...projectionVersion(next, "application") }, ["signature_id"]),
      ...Object.values(app.documents || {}).flat().map(document => sheetOperation("application", "Documents", { application_id: app.id, document_id: document.id, category: document.category, original_file_name: document.fileName, mime_type: document.mimeType, size_bytes: document.size, drive_file_id: document.storageProvider === "s3" ? "" : document.documentId, storage_provider: document.storageProvider || "legacy", storage_key: document.storageKey || "", storage_version_id: document.storageVersionId || "", uploaded_at: document.uploadedAt, sha256: document.checksum, malware_scan_status: document.malwareScanStatus, ...projectionVersion(next, "application") }, ["document_id"])),
      auditSheetOperation(audit),
      sheetOperation("operations", "Progress", { application_id: app.id, current_stage: status === "submitted" ? "complete" : status === "staff_review_required" ? "staff_review" : "guardian_signatures", status, revision: app.revision, last_saved_at: app.updatedAt, last_activity_at: signedAt, percent_complete: status === "submitted" ? 100 : 95, ...projectionVersion(next, "application") }, ["application_id"]),
      sheetOperation("operations", "Application Invitations", { invitation_id: app.invitationId, application_id: invitation?.applicationId || app.id, application_ids_json: invitationApplicationIds(invitation || { applicationId: app.id }), recipient_contact_id: app.contactId, recipient_email: app.recipientEmail, student_id: invitation?.studentId || app.studentId, source_eoi_id: invitation?.sourceEoiId || app.sourceEoiId, status: invitation?.status || "active", created_at: invitation?.createdAt || app.createdAt, expires_at: invitation?.expiresAt ? invitationExpiryIso(invitation) : "", first_sent_at: invitation?.firstSentAt || "", last_sent_at: invitation?.lastSentAt || "", send_count: invitation?.sendCount || 1, opened_at: invitation?.openedAt || "", verified_at: invitation?.verifiedAt || "", submitted_at: signedAt, ...projectionVersion(next, "application") }, ["invitation_id"]),
      emailEvent({ messageType: "application_submitted", workflow: "application", recordId: app.id, recipientEmail: app.recipientEmail, at: signedAt }),
      ...taskEmails.map(mail => emailEvent({ messageType: "signature_invitation", workflow: "application", recordId: app.id, recipientEmail: mail.to, at: signedAt }))
    ];
    const confirmation = withOpeningNotice(applicationSubmitted({ firstName: values.app_guardian_0_first, studentName: `${values.student_first} ${values.student_last}`, reference, pendingSignatures: status !== "submitted" }), app.formVersion);
    const emailEvents = [emailOutbox({ to: app.recipientEmail, ...confirmation, tags: { workflow: "application", message_type: "submitted", record_id: app.id } }, clock()), ...taskEmails.map(mail => emailOutbox(mail, clock()))];
    const slackNotifications = slackStatusNotifications(slack, next, clock());
    try {
      await store.submitApplication({ applicationId: app.id, expectedRevision: app.revision, application: next, revisionRecord: applicationRevision(next, { kind: "submitted", values, savedAt: signedAt, saveMode: "submission" }), signatureTasks, outboxEvents: [...emailEvents, ...slackNotifications, ...operations.map(operation => sheetOutbox(operation, clock()))], auditEvents: [audit] });
    } catch (error) {
      await Promise.all([removeArtifact(snapshot, "application_submission_failed"), removeArtifact(signatureFile, "application_submission_failed")]);
      throw error;
    }
    await dispatchOutbox(50);
    const statusSessionToken = await issueStatusSession(invitation || { id: app.invitationId }, next, session.email, session);
    return { applicationId: app.id, reference, status, requiresStaffReview, statusSessionToken, ...(session.portalAnchor ? { absoluteExpiresAt: session.absoluteExpiresAt } : {}), expiresInSeconds: APPLICATION_SESSION_IDLE_MS / 1000, idleTimeoutSeconds: APPLICATION_SESSION_IDLE_MS / 1000, absoluteTimeoutSeconds: APPLICATION_SESSION_ABSOLUTE_MS / 1000, statusContext: statusContext(next) };
  }

  async function requestSignatureCode(event) {
    const body = parseBody(event, 20_000);
    const rawTask = safeText(body.taskToken, 1000);
    const taskHash = sha256(rawTask);
    const email = normalizeEmail(body.email);
    const task = await store.getSignatureTask(taskHash);
    for (const [key, limit, seconds] of [[`sign-cooldown:${taskHash}:${sha256(email)}`, 1, 30], [`sign-task:${taskHash}`, 5, 1800]]) if (!await store.checkRateLimit(key, limit, seconds)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another verification code.");
    const app = task ? await store.getApplication(task.applicationId) : null;
    const control = app && task ? signerControl(app, task.guardianId, task) : null;
    // A private, current link and matching invited email may acknowledge completion,
    // without disclosing the child or application or consuming a sibling's email quota.
    const alreadySigned = task?.status === "signed" && task.expiresAt > clock() && task.email === email && control?.contactPermission && control.taskTokenHash === taskHash && control.currentEmail === email && control.signatureStatus === "complete" && task.revisionHash === app.revisionHash && app.signatures?.some(signature => signature.guardianId === task.guardianId && signature.revisionHash === task.revisionHash);
    if (alreadySigned) return { signingStatus: "already_signed", message: "Your signature has already been recorded for this application. To sign for another child, open that child's separate signature-request email." };
    if (!await store.checkRateLimit(`sign-email:${sha256(email)}`, 5, 1800)) throw appError(429, "OTP_RATE_LIMIT", "Please wait before requesting another verification code.");
    const valid = task && task.status === "invited" && task.expiresAt > clock() && task.email === email && app?.status === "pending_signatures" && control?.contactPermission && control.taskTokenHash === taskHash && control.currentEmail === email && control.signatureStatus === "pending";
    const challengeId = id("challenge");
    if (valid) {
      const verificationCode = code();
      await store.putChallenge({ id: challengeId, purpose: "application_signature", subjectHash: taskHash, email, applicationId: task.applicationId, guardianId: task.guardianId, taskGeneration: task.generation || 1, codeHmac: hmac(otpSecret, `${challengeId}:${verificationCode}`), attempts: 0, maxAttempts: 5, createdAt: clock(), expiresAt: clock() + 600_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
      await mailer.send({ to: email, ...signatureOtp({ code: verificationCode }), tags: { workflow: "application", message_type: "signature_otp", record_id: app.id } });
    }
    return { challengeId, expiresInSeconds: 600, resendAfterSeconds: 30, message: "If this signing request is awaiting your signature and the email address matches, a verification code has been sent." };
  }

  async function markSignatureOpened(event) {
    const body = parseBody(event, 20_000);
    const taskHash = sha256(safeText(body.taskToken, 1000));
    const task = await store.getSignatureTask(taskHash);
    if (task?.status === "invited" && task.expiresAt > clock()) {
      const app = await store.getApplication(task.applicationId);
      const control = app && signerControl(app, task.guardianId, task);
      if (app?.status === "pending_signatures" && control?.contactPermission && control.taskTokenHash === taskHash && control.signatureStatus === "pending") {
        await store.recordSignatureProgress?.({ applicationId: app.id, guardianIndex: task.guardianIndex, taskTokenHash: taskHash, requestStatus: "opened", at: nowIso() });
      }
    }
    return { available: true };
  }

  async function verifySignatureCode(event) {
    const body = parseBody(event, 20_000);
    const taskHash = sha256(safeText(body.taskToken, 1000));
    const challengeId = safeText(body.challengeId, 200);
    const challenge = await store.getChallenge(challengeId);
    const task = await store.getSignatureTask(taskHash);
    const app = task ? await store.getApplication(task.applicationId) : null;
    const control = app && task ? signerControl(app, task.guardianId, task) : null;
    if (!challenge || challenge.purpose !== "application_signature" || challenge.subjectHash !== taskHash || !task || task.status !== "invited" || task.expiresAt <= clock() || challenge.taskGeneration !== (task.generation || 1) || app?.status !== "pending_signatures" || !control?.contactPermission || control.taskTokenHash !== taskHash || control.currentEmail !== task.email || control.signatureStatus !== "pending") throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code.");
    const consumed = await store.consumeChallenge(challengeId, hmac(otpSecret, `${challengeId}:${safeText(body.code, 12)}`), clock());
    if (!consumed) { await store.failChallenge(challengeId); throw appError(401, "OTP_INVALID", "The code is invalid or expired. Request a new code."); }
    const rawSession = token();
    await store.putSession({ tokenHash: sha256(rawSession), scope: "application_signature", applicationId: task.applicationId, taskTokenHash: taskHash, taskGeneration: task.generation || 1, guardianId: task.guardianId, guardianIndex: task.guardianIndex, email: task.email, createdAt: clock(), expiresAt: clock() + 30 * 60_000, ttl: Math.floor((clock() + 86400_000) / 1000) });
    await store.recordSignatureProgress?.({ applicationId: app.id, guardianIndex: task.guardianIndex, taskTokenHash: taskHash, requestStatus: "verified", at: nowIso() });
    return { sessionToken: rawSession, expiresInSeconds: 1800, context: await signatureContext(task) };
  }

  async function signatureContext(task) {
    const app = await store.getApplication(task.applicationId);
    const control = app && signerControl(app, task.guardianId, task);
    if (!app || app.status !== "pending_signatures" || task.revisionHash !== app.revisionHash || task.status !== "invited" || !control?.contactPermission || control.taskTokenHash !== task.tokenHash || control.currentEmail !== task.email || control.signatureStatus !== "pending") throw appError(409, "SIGNATURE_TASK_UNAVAILABLE", "This signing request is no longer available.");
    requireRecordDefinition(app, "application");
    const index = task.guardianIndex;
    const reviewApp = { ...app, values: { ...app.values, [`app_guardian_${index}_email`]: control.currentEmail } };
    const review = buildApplicationReview(reviewApp, index);
    review.conditions = { previous_school_permission: app.values.previous_school_permission, fee_option: app.values.fee_option };
    return { reference: app.reference, revision: app.revision, studentName: `${app.values.student_first} ${app.values.student_last}`, signerName: `${app.values[`app_guardian_${index}_first`]} ${app.values[`app_guardian_${index}_last`]}`.trim(), signerEmail: task.email, declarations: { ip: "I acknowledge that my network address will be recorded securely for administrative, security and legal compliance purposes.", terms: "I have reviewed the Application for Enrolment and declare that I have read, understood and consented to the matters it contains." }, review };
  }

  async function submitSignature(event) {
    const session = await requireSession(event, "application_signature");
    const body = parseBody(event);
    if (!truthy(body.reviewAcknowledged)) throw appError(422, "REVIEW_REQUIRED", "Confirm that you reviewed the submitted application before signing.");
    if (!truthy(body.ipAcknowledged) || !truthy(body.termsAcknowledged)) throw appError(422, "DECLARATION_REQUIRED", "Acknowledge both declarations before signing.");
    const app = await store.getApplication(session.applicationId);
    const task = await store.getSignatureTask(session.taskTokenHash);
    const control = app && signerControl(app, session.guardianId, task);
    if (!app || app.status !== "pending_signatures" || !task || task.status !== "invited" || task.revisionHash !== app.revisionHash || task.generation !== session.taskGeneration || !control?.contactPermission || control.taskTokenHash !== session.taskTokenHash || control.currentEmail !== session.email || control.signatureStatus !== "pending") throw appError(409, "SIGNATURE_TASK_UNAVAILABLE", "This signing request is no longer available.");
    const bytes = signatureBytes(body.signatureDataUrl);
    const signatureId = id("sig");
    const signatureFile = await artifacts.storeSignature({ applicationId: app.id, guardianId: session.guardianId, signatureId, data: bytes });
    const signedAt = nowIso();
    const signature = { id: signatureId, guardianId: session.guardianId, signerName: `${app.values[`app_guardian_${session.guardianIndex}_first`]} ${app.values[`app_guardian_${session.guardianIndex}_last`]}`.trim(), signerEmail: session.email, signedAt, revision: app.revision, revisionHash: app.revisionHash, fileId: signatureFile.id, storageProvider: signatureFile.storageProvider, storageVersionId: signatureFile.storageVersionId, networkFingerprint: networkFingerprint(event), reviewAcknowledged: true, ipAcknowledged: true, termsAcknowledged: true };
    const signatures = [...(app.signatures || []), signature];
    const signerControls = (app.signerControls || []).map(item => item.guardianId === session.guardianId ? { ...item, signatureStatus: "complete", requestStatus: "complete", completedAt: signedAt, signedDocumentRevision: app.revisionHash } : item);
    const hasPendingElectronic = signerControls.some(pendingElectronicControl);
    const status = hasPendingElectronic ? "pending_signatures" : app.requiresStaffReview ? "staff_review_required" : "submitted";
    const next = { ...app, signatures, signerControls, signatureControlRevision: Number(app.signatureControlRevision || 0) + 1, status, completedAt: status === "submitted" ? signedAt : "", updatedAt: signedAt };
    const audit = createAuditEvent({ workflow: "application", recordId: app.id, invitationId: app.invitationId, type: "application.guardian_signed", at: signedAt, actorId: session.email, stage: "guardian_signature", details: { guardianId: session.guardianId, reviewAcknowledged: true, status } });
    const operations = [
      sheetOperation("application", "Applications", mapApplicationRow(next), ["application_id"]),
      sheetOperation("application", "Guardians", guardianRow(next, splitApplication(app.values, app.id, app.guardianCount, app.emergencyCount || 2).guardians[session.guardianIndex], session.guardianIndex, "signed"), ["application_id", "guardian_id"]),
      sheetOperation("application", "Signatures", { application_id: app.id, signature_id: signature.id, guardian_id: signature.guardianId, signer_name: signature.signerName, signer_email: signature.signerEmail, signature_status: "signed", signed_at: signedAt, revision: app.revision, revision_hash: app.revisionHash, signature_file_id: signature.fileId, network_fingerprint: signature.networkFingerprint, ip_recording_acknowledged: "Confirmed", application_terms_acknowledged: "Confirmed", ...projectionVersion(next, "application") }, ["signature_id"]),
      auditSheetOperation(audit),
      sheetOperation("operations", "Progress", { application_id: app.id, current_stage: status === "submitted" ? "complete" : status === "staff_review_required" ? "staff_review" : "guardian_signatures", status, revision: app.revision, last_saved_at: app.updatedAt, last_activity_at: signedAt, percent_complete: status === "submitted" ? 100 : 95, ...projectionVersion(next, "application") }, ["application_id"])
    ];
    const emails = [];
    if (status === "submitted") {
      for (const recipient of signerControls.filter(item => item.contactPermission)) {
        if (recipient.currentEmail) emails.push(emailOutbox({ to: recipient.currentEmail, ...withOpeningNotice(applicationComplete({ firstName: app.values[`app_guardian_${recipient.guardianIndex}_first`], studentName: `${app.values.student_first} ${app.values.student_last}`, reference: app.reference }), app.formVersion), tags: { workflow: "application", message_type: "complete", record_id: app.id } }, clock()));
      }
    }
    const slackNotifications = slackStatusNotifications(slack, next, clock());
    try {
      await store.completeSignature({ applicationId: app.id, taskTokenHash: session.taskTokenHash, guardianIndex: session.guardianIndex, application: next, outboxEvents: [...emails, ...slackNotifications, ...operations.map(operation => sheetOutbox(operation, clock()))], auditEvents: [audit] });
    } catch (error) {
      await removeArtifact(signatureFile, "guardian_signature_transaction_failed");
      throw error;
    }
    await dispatchOutbox(50);
    return { applicationId: app.id, reference: app.reference, status };
  }

  async function dispatchOutbox(limit = 25) {
    const items = await store.listOutbox(limit);
    let completed = 0;
    let failed = 0;
    for (const item of items) {
      const claimed = await store.claimOutbox(item, clock());
      if (!claimed) continue;
      try {
        const tracking = item.data.kind === "email" ? item.data.payload?._tracking : null;
        if (['offer_family_invitation','offer_family_receipt'].includes(tracking?.kind)) {
          const task=await store.getOfferTask(tracking.taskTokenHash);
          const access=await offerTaskAccess(store,task,clock(),{all:tracking.kind==='offer_family_invitation'});
          const deliverable=task?.familyId===tracking.familyId && task.email===item.data.payload.to && access.length>0 && (!tracking.offerId || access.some(x=>x.offer.id===tracking.offerId));
          if(!deliverable){
            if(tracking.kind==='offer_family_invitation')await store.recordOfferDelivery({tokenHash:tracking.taskTokenHash,status:'suppressed',rank:100,at:nowIso()});
            await store.completeOutbox(item,{suppressed:true,reason:'offer_contact_unavailable'});completed+=1;continue;
          }
        }
        if (tracking?.kind === "signature_request") {
          const [task, app] = await Promise.all([store.getSignatureTask(tracking.taskTokenHash), store.getApplication(tracking.applicationId)]);
          const control = app && signerControl(app, tracking.guardianId, task);
          const deliverable = task?.status === "invited" && app?.status === "pending_signatures" && control?.contactPermission && control.taskTokenHash === tracking.taskTokenHash && control.signatureStatus === "pending";
          if (!deliverable) {
            await store.completeOutbox(item, { suppressed: true, reason: "signature_request_revoked" });
            completed += 1;
            continue;
          }
        }
        let result;
        if (item.data.kind === "email") {
          const payload={...item.data.payload};
          if(payload._offerLetter){
            const ref=payload._offerLetter,family=await store.getOfferFamily(ref.familyId);
            const account=family?.accounts.find(a=>a.tokenHash===tracking?.taskTokenHash);
            if(tracking?.kind!=='offer_family_invitation' || !account?.primary || family.id!==tracking.familyId || family.letterFileId!==ref.fileId || family.letterHash!==ref.sha256)throw new Error('Offer attachment reference is invalid.');
            const data=await drive.readOfferLetter(ref);payload.attachments=[{fileName:'Rosewood-offer.pdf',contentType:'application/pdf',data}];
          }
          if(payload._offerRecord){
            const ref=payload._offerRecord,offer=await store.getOffer(ref.offerId),saved=offer?.acceptanceRecord;
            if(payload._offerLetter || tracking?.kind!=='offer_family_receipt' || payload.tags?.message_type!=='offer_complete' || tracking.offerId!==ref.offerId || tracking.familyId!==offer?.familyId || offer?.status!=='signed_conditional' || !saved || ['offerId','revision','packetHash','fileId','sha256'].some(key=>saved[key]!==ref[key]) || ref.packetHash!==offer.packetHash)throw new Error('Acceptance attachment reference is invalid.');
            const data=await drive.readOfferRecord(ref);payload.attachments=[{fileName:'Rosewood-signed-acceptance.pdf',contentType:'application/pdf',data}];
          }
          result=await mailer.send(payload);
          if(tracking?.kind==='offer_family_invitation')await store.recordOfferDelivery({tokenHash:tracking.taskTokenHash,status:'accepted_by_ses',rank:SES_FEEDBACK_RANK.accepted_by_ses,at:nowIso()});
        }
        else if (item.data.kind === "sheet") result = await sheets.apply(item.data.payload);
        else if (item.data.kind === "slack") result = await slack.send(item.data.payload);
        else throw new Error(`Unsupported outbox event kind: ${item.data.kind}`);
        if (tracking?.kind === "signature_request") {
          await store.recordSignatureProgress?.({ applicationId: tracking.applicationId, guardianIndex: tracking.guardianIndex, taskTokenHash: tracking.taskTokenHash, requestStatus: "sent", at: nowIso(), messageId: result?.messageId || "" });
        }
        if (tracking?.kind === "case_message") {
          await store.recordCaseMessageDelivery?.({ applicationId: tracking.applicationId, messageId: tracking.messageId, deliveryStatus: "accepted_by_ses", at: nowIso(), messageIdFromProvider: result?.messageId || "" });
        }
        if (tracking?.kind === "family_case_message") {
          await store.recordFamilyMessageDelivery?.({ messageId: tracking.familyMessageId, recipientCopyId: tracking.recipientCopyId, deliveryStatus: "accepted_by_ses", deliveryRank: SES_FEEDBACK_RANK.accepted_by_ses, at: nowIso(), messageIdFromProvider: result?.messageId || "" });
        }
        await store.completeOutbox(item, result || { completed: true });
        completed += 1;
      } catch (error) {
        failed += 1;
        const attempts = Number(claimed.attempts || 1);
        if (attempts >= MAX_OUTBOX_ATTEMPTS && store.failOutbox) {
          try {
            await store.failOutbox(item, { attempts, failedAt: nowIso(), errorCode: error.code || error.name || "ERROR" });
            console.error("Rosewood outbox permanently failed", { id: item.data.id, kind: item.data.kind, attempts, code: error.code || error.name || "ERROR" });
          } catch (terminalError) {
            await store.releaseOutbox(item).catch(() => {});
            console.error("Rosewood outbox terminal handling failed", { id: item.data.id, kind: item.data.kind, code: terminalError.code || terminalError.name || "ERROR" });
          }
        } else {
          await store.releaseOutbox(item).catch(() => {});
          console.error("Rosewood outbox delivery failed", { id: item.data.id, kind: item.data.kind, attempts, code: error.code || error.name || "ERROR" });
        }
      }
    }
    return { examined: items.length, completed, failed };
  }

  const familyPortal = createFamilyPortal({ store, env, clock, requireSession, parseBody });
  const routes = new Map([
    ["GET /v6/family/context", familyPortal.context],
    ["POST /v6/family/open", familyPortal.open],
    ["GET /v6/health", async () => ({ status: "ok", schemaVersion: SCHEMA_VERSION, formVersions: { eoi: currentFormDefinition("eoi").formVersion, application: currentFormDefinition("application").formVersion, applicationLinkRequest: APPLICATION_REQUEST_CONTRACT.formVersion, communityEnquiry: COMMUNITY_ENQUIRY_CONTRACT.formVersion }, features: { communityEnquiries: true, cohortPlanning: true, familyCommunications: true, conditionalOffers: env.ENROLMENT_OFFERS_ENABLED === "true" } })],
    ["POST /v6/session/logout", logoutSession],
    ["POST /v6/staff/access/request-code", requestStaffCode],
    ["POST /v6/staff/access/verify-code", verifyStaffCode],
    ["GET /v6/staff/dashboard", getStaffDashboard],
    ["GET /v6/staff/cohort-planning", getStaffCohortPlanning],
    ["POST /v6/staff/prospects", saveStaffProspect],
    ["POST /v6/staff/prospects/archive", archiveStaffProspect],
    ["POST /v6/staff/prospects/application-link", linkStaffProspectApplication],
    ["POST /v6/staff/applications/detail", getStaffApplicationDetail],
    ["POST /v6/staff/applications/documents/preview", createStaffDocumentPreview],
    ["POST /v6/staff/applications/revision", getStaffApplicationRevision],
    ["POST /v6/staff/applications/review", saveStaffCaseReview],
    ["POST /v6/staff/applications/communications/context", getStaffCommunicationContext],
    ["POST /v6/staff/applications/messages/draft", saveStaffCaseMessageDraft],
    ["POST /v6/staff/applications/messages/test", testStaffCaseMessage],
    ["POST /v6/staff/applications/messages/send", sendStaffCaseMessage],
    ["POST /v6/staff/family-messages/preview", previewStaffFamilyMessage],
    ["POST /v6/staff/family-messages/review", reviewStaffFamilyMessage],
    ["POST /v6/staff/family-messages/send", sendStaffFamilyMessage],
    ["GET /v6/staff/meetings", listStaffMeetings],
    ["POST /v6/staff/meetings/series", createStaffMeetingSeries],
    ["POST /v6/staff/meetings/slots", createStaffMeetingSlot],
    ["POST /v6/staff/meetings/slots/bulk", createStaffMeetingSlots],
    ["POST /v6/staff/applications/meeting-invitations", inviteApplicationToMeeting],
    ["POST /v6/staff/invitations", createStaffInvitation],
    ["POST /v6/staff/invitations/resend", resendStaffInvitation],
    ["POST /v6/staff/invitations/renew-access", renewStaffInvitationAccess],
    ["POST /v6/staff/applications/contact-permission", changeStaffContactPermission],
    ["GET /v6/eoi/config", getEoiConfig],
    ["POST /v6/eoi", submitEoi],
    ["POST /v6/application-link-requests", submitApplicationLinkRequest],
    ["POST /v6/community-enquiries", submitCommunityEnquiry],
    ["POST /v6/application/access/request-code", requestApplicationCode],
    ["POST /v6/application/access/verify-code", verifyApplicationCode],
    ["GET /v6/application/family", getFamilyContext],
    ["POST /v6/application/records/select", selectFamilyApplication],
    ["POST /v6/application/status/select", selectApplicationStatus],
    ["GET /v6/application/status", getApplicationStatus],
    ["POST /v6/application/status/signatures/resend", resendSignatureRequest],
    ["POST /v6/application/status/signatures/correction/request-code", requestCorrectionCode],
    ["POST /v6/application/status/signatures/correction/verify-code", verifyCorrectionCode],
    ["POST /v6/application/status/signatures/correction/confirm", confirmSignerEmailCorrection],
    ["POST /v6/application/records", startFamilyApplication],
    ["GET /v6/application/context", getContext],
    ["PUT /v6/application/draft", saveDraft],
    ["POST /v6/application/documents/start", startUpload],
    ["POST /v6/application/documents/confirm", confirmUpload],
    ["POST /v6/application/submit", submitApplication],
    ["POST /v6/application/signatures/request-code", requestSignatureCode],
    ["POST /v6/application/signatures/opened", markSignatureOpened],
    ["POST /v6/application/signatures/verify-code", verifySignatureCode],
    ["POST /v6/application/signatures/submit", submitSignature]
    ,["POST /v6/meetings/request-code", requestMeetingCode]
    ,["POST /v6/meetings/verify-code", verifyMeetingCode]
    ,["GET /v6/meetings/context", getMeetingContext]
    ,["POST /v6/meetings/book", bookMeeting]
  ]);

  for (const [route, action] of createOfferRoutes({ store, drive, mailer, env, clock, parseBody, requireStaffSession, requireSession, networkFingerprint, signatureBytes, createAuditEvent, emailOutbox, slack, slackOutbox, offerOtp, dispatchOutbox })) routes.set(route, action);

  async function handler(event) {
    const origin = headers(event).origin || allowedOrigins[0];
    if (event?.source === "aws.events") return dispatchOutbox(50);
    if (event?.Records?.some(record => record?.EventSource === "aws:sns" || record?.eventSource === "aws:sns")) return processSesFeedback(event);
    if (method(event) === "OPTIONS") return response(204, {}, origin);
    try {
      if (!allowedOrigins.includes(origin)) throw appError(403, "ORIGIN_NOT_ALLOWED", "This request origin is not permitted.");
      const route = routes.get(`${method(event)} ${path(event)}`);
      if (!route) throw appError(404, "NOT_FOUND", "The requested endpoint does not exist.");
      return response(200, await route(event), origin);
    } catch (error) {
      console.error("Rosewood request failed", { path: path(event), code: error.code, message: error.message });
      return response(error.status || 500, { error: error.code || "INTERNAL_ERROR", message: error.status ? error.message : "The service could not complete this request.", ...(error.details ? { details: error.details } : {}) }, origin);
    }
  }

  handler.dispatchOutbox = dispatchOutbox;
  handler.processSesFeedback = processSesFeedback;
  return handler;
}

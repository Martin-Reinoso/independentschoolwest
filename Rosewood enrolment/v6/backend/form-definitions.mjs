import { ENTRY_POLICY } from "./entry-policy.mjs";
import crypto from "node:crypto";
import {
  APPLICATION_FIELD_PREFIXES,
  APPLICATION_REQUIRED_FIELDS,
  APPLICATION_STATIC_FIELDS,
  APPLICATION_V7_REQUIRED_FIELDS,
  APPLICATION_V7_STATIC_FIELDS,
  APPLICATION_V8_REQUIRED_FIELDS,
  APPLICATION_V8_STATIC_FIELDS,
  APPLICATION_V14_REQUIRED_FIELDS,
  APPLICATION_SURVEY_FIELDS,
  EOI_FIELDS,
  EOI_REQUIRED,
  SCHEMA_VERSION
} from "./schema.mjs";

export const CURRENT_FORM_VERSIONS = Object.freeze({
  eoi: "rosewood-eoi-2026.39",
  application: "rosewood-application-2026.40"
});

const LEGACY_SCHEMA_VERSION = "rosewood-v6-2026-08-05";
const V6_SCHEMA_VERSION = "rosewood-v6-2026-08-08-contact-permission";
const V7_SCHEMA_VERSION = "rosewood-v6-2026-08-08-form-v7";

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(canonical(value));
}

export function definitionHash(definition) {
  return crypto.createHash("sha256").update(canonicalJson(definition), "utf8").digest("hex");
}

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function complete(definition) {
  const immutableDefinition = canonical(definition);
  return freeze({ ...immutableDefinition, definitionHash: definitionHash(immutableDefinition) });
}

const v5FrontendAssetHashes = freeze({
  "pages/rosewood-enrolment-v6.html": "66802dde73b6bc5cbddca4eded58223e6f211decc707cf9299a5c7fae426d86f",
  "pages/rosewood-enrolment-v6.js": "77f741579f649ea0caba76bd2336b03c36d15863703b55adf76ee91c9de77844",
  "pages/rosewood-enrolment-v6.css": "0848d71ab246d03dce47dd1515f699a7857c4db8ffe9a6d83354f36e86ee31d7",
  "pages/rosewood-enrolment-policies-v6.js": "8bf2abedcf2b9aa70e6ff55b3d837a96604dc06784d8f46b68b637056a4ce095",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.docx": "e4f59b3928a36f98dc38392ca33ddef599bdca4be7c84eefa6a23dac5d91ca2a",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.pdf": "6b2d99d805ca87c71c4a774d07320786517b023ca6a82421fe18d060a6dd2f3d",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.docx": "042abe1f25ccd8acfc640365ca3cfc4aaa5eb6ea5b25576e5d407e0d7778066f",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.pdf": "88d011503e2184130d1a33ee3d6a074cd5d192ccf1da3a3f0a8a4700d2ce3097",
  "pages/rosewood-policies/privacy-policy-rosewood-college.docx": "f0cde7768b7ab470a41f95885f409797aacb9f3154cc2e58332144aaa6f26823",
  "pages/rosewood-policies/privacy-policy-rosewood-college.pdf": "cb7fa03cd8be070c3b31a6d48e1498f18a36b73f327d6d03bda5efc1bf348b99"
});

const eoi2026v1 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.1",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js11-css6",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "3da970686fcadaf857a362158e90d5b79518ae3bcc270c9e34ee667993b9643f",
      "pages/rosewood-enrolment-v6.js": "f115503d405ebd546183968d3db71c5135baf211467c920c00911c7b55841f71"
    },
    validator: "schema.mjs#validateEoi"
  },
  contract: {
    fields: EOI_FIELDS,
    requiredFields: EOI_REQUIRED,
    conditionalRules: [
      { when: { field: "eoi_needs", equals: "Yes" }, required: ["eoi_need_category"] }
    ]
  }
});

const eoi2026v2 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.2",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js12-css7",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "cecc8b37c3f2b2cfdedd998e7efec6ed4edbc7f9933553a6a188df9b089f36ea",
      "pages/rosewood-enrolment-v6.js": "cf8f8caa5d3695e56519f607887dc709594f37d170af22778a2f0e0fd1892557"
    },
    validator: "schema.mjs#validateEoi"
  },
  contract: {
    fields: EOI_FIELDS,
    requiredFields: EOI_REQUIRED,
    conditionalRules: [
      { when: { field: "eoi_needs", equals: "Yes" }, required: ["eoi_need_category"] }
    ]
  }
});

const eoi2026v3 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.3",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js13-css8",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "0a6e9e91f41e5718138dc2772aa8a025a753f1d7c919c45379a313e53384f0c1",
      "pages/rosewood-enrolment-v6.js": "56de99e7b1ab9b58320fd29ca23df2ce1e3119e5906cbd1b4317171bc0a7c384"
    },
    validator: "schema.mjs#validateEoi"
  },
  contract: {
    fields: EOI_FIELDS,
    requiredFields: EOI_REQUIRED,
    conditionalRules: [
      { when: { field: "eoi_needs", equals: "Yes" }, required: ["eoi_need_category"] }
    ]
  }
});

const eoi2026v4 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.4",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js14-css9",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "2cf713664c75e30dd631651d351e94c1368c967edaf08acde7c8012f159bb1c6",
      "pages/rosewood-enrolment-v6.js": "ad216fff622a5cf122ac0d57095cb770715dc760652a1e152db8aa3f18fb569c"
    },
    validator: "schema.mjs#validateEoi"
  },
  contract: {
    fields: EOI_FIELDS,
    requiredFields: EOI_REQUIRED,
    conditionalRules: [
      { when: { field: "eoi_needs", equals: "Yes" }, required: ["eoi_need_category"] }
    ]
  }
});

const eoi2026v5 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.5",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js15-css10-policy1",
    frontendAssetHashes: v5FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v4.contract
});

const application2026v1 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.1",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js11-css6",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "3da970686fcadaf857a362158e90d5b79518ae3bcc270c9e34ee667993b9643f",
      "pages/rosewood-enrolment-v6.js": "f115503d405ebd546183968d3db71c5135baf211467c920c00911c7b55841f71"
    },
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_STATIC_FIELDS,
    requiredFields: APPLICATION_REQUIRED_FIELDS,
    repeatedGroups: {
      guardians: { prefix: "app_guardian_{index}_", minimum: 1, maximum: 6 },
      emergencyContacts: { prefix: "emergency_{index}_", minimum: 2, maximum: 6 }
    },
    conditionalRules: [
      { when: { field: "student_religion", equals: "Other" }, required: ["student_religion_other"] },
      { when: { field: "current_school", equals: "Other" }, required: ["current_school_other"] },
      { when: { field: "future_siblings", equals: "Yes" }, required: ["future_sibling_count"] },
      { when: { field: "australian_citizen", equals: "No" }, required: ["residency_evidence"] },
      { when: { field: "additional_needs", equals: "Yes" }, required: ["need_categories"] },
      { when: { field: "fee_option", equals: "Both Parents / Guardian" }, required: ["fee_both_nominee", "fee_both_date"] },
      { when: { field: "fee_option", equals: "One Parent / Guardian" }, required: ["fee_one_nominee", "fee_one_date"] }
    ]
  }
});

const application2026v2 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.2",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js12-css7",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "cecc8b37c3f2b2cfdedd998e7efec6ed4edbc7f9933553a6a188df9b089f36ea",
      "pages/rosewood-enrolment-v6.js": "cf8f8caa5d3695e56519f607887dc709594f37d170af22778a2f0e0fd1892557"
    },
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_STATIC_FIELDS,
    requiredFields: APPLICATION_REQUIRED_FIELDS,
    repeatedGroups: {
      guardians: { prefix: "app_guardian_{index}_", minimum: 1, maximum: 6 },
      emergencyContacts: { prefix: "emergency_{index}_", minimum: 2, maximum: 6 }
    },
    conditionalRules: [
      { when: { field: "student_religion", equals: "Other" }, required: ["student_religion_other"] },
      { when: { field: "current_school", equals: "Other" }, required: ["current_school_other"] },
      { when: { field: "future_siblings", equals: "Yes" }, required: ["future_sibling_count"] },
      { when: { field: "australian_citizen", equals: "No" }, required: ["residency_evidence"] },
      { when: { field: "additional_needs", equals: "Yes" }, required: ["need_categories"] },
      { when: { field: "fee_option", equals: "Both Parents / Guardian" }, required: ["fee_both_nominee", "fee_both_date"] },
      { when: { field: "fee_option", equals: "One Parent / Guardian" }, required: ["fee_one_nominee", "fee_one_date"] }
    ]
  }
});

const application2026v3 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.3",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js13-css8",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "0a6e9e91f41e5718138dc2772aa8a025a753f1d7c919c45379a313e53384f0c1",
      "pages/rosewood-enrolment-v6.js": "56de99e7b1ab9b58320fd29ca23df2ce1e3119e5906cbd1b4317171bc0a7c384"
    },
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_STATIC_FIELDS,
    requiredFields: APPLICATION_REQUIRED_FIELDS,
    repeatedGroups: {
      guardians: { prefix: "app_guardian_{index}_", minimum: 1, maximum: 6 },
      emergencyContacts: { prefix: "emergency_{index}_", minimum: 2, maximum: 6 }
    },
    conditionalRules: [
      { when: { field: "student_religion", equals: "Other" }, required: ["student_religion_other"] },
      { when: { field: "current_school", equals: "Other" }, required: ["current_school_other"] },
      { when: { field: "future_siblings", equals: "Yes" }, required: ["future_sibling_count"] },
      { when: { field: "australian_citizen", equals: "No" }, required: ["residency_evidence"] },
      { when: { field: "additional_needs", equals: "Yes" }, required: ["need_categories"] },
      { when: { field: "fee_option", equals: "Both Parents / Guardian" }, required: ["fee_both_nominee", "fee_both_date"] },
      { when: { field: "fee_option", equals: "One Parent / Guardian" }, required: ["fee_one_nominee", "fee_one_date"] }
    ]
  }
});

const application2026v4 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.4",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js14-css9",
    frontendAssetHashes: {
      "pages/rosewood-enrolment-v6.html": "2cf713664c75e30dd631651d351e94c1368c967edaf08acde7c8012f159bb1c6",
      "pages/rosewood-enrolment-v6.js": "ad216fff622a5cf122ac0d57095cb770715dc760652a1e152db8aa3f18fb569c"
    },
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_STATIC_FIELDS,
    requiredFields: APPLICATION_REQUIRED_FIELDS,
    repeatedGroups: {
      guardians: { prefix: "app_guardian_{index}_", minimum: 1, maximum: 6 },
      emergencyContacts: { prefix: "emergency_{index}_", minimum: 2, maximum: 6 }
    },
    conditionalRules: [
      { when: { field: "student_religion", equals: "Other" }, required: ["student_religion_other"] },
      { when: { field: "current_school", equals: "Other" }, required: ["current_school_other"] },
      { when: { field: "future_siblings", equals: "Yes" }, required: ["future_sibling_count"] },
      { when: { field: "australian_citizen", equals: "No" }, required: ["residency_evidence"] },
      { when: { field: "additional_needs", equals: "Yes" }, required: ["need_categories"] },
      { when: { field: "fee_option", equals: "Both Parents / Guardian" }, required: ["fee_both_nominee", "fee_both_date"] },
      { when: { field: "fee_option", equals: "One Parent / Guardian" }, required: ["fee_one_nominee", "fee_one_date"] }
    ]
  }
});

const application2026v5 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.5",
  schemaVersion: LEGACY_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js15-css10-policy1",
    frontendAssetHashes: v5FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v4.contract
});

const v6FrontendAssetHashes = freeze({
  "pages/rosewood-enrolment-v6.html": "4aca040809f958c94327aa466cf0da14805237ee13bdbae6a4fd30eb1e5f2dc5",
  "pages/rosewood-enrolment-v6.js": "71010e9e9d223404c8c38778b6ddc39729d286ec3e45dd10af2a21c750c2f28f",
  "pages/rosewood-enrolment-v6.css": "bd39de88daf238117420909c90d09767a7f2186dfda2a62ec86aac57dfdbe71b",
  "pages/rosewood-enrolment-admin-v6.html": "123619ac62efbe9aef6239b443e7fc68f801da0a7c406d3082dc88e7101bd00d",
  "pages/rosewood-enrolment-admin-v6.js": "da573dec2d36dad58f8c55e529aa8c4670d0a2324f3d467a395122149dc1d08b",
  "pages/rosewood-enrolment-admin-v6.css": "f78a0983c0a03a01421f4b268cd94646b26d1e7e9b464c10c92ef47d82d09bbd",
  "pages/rosewood-application-sign-v6.html": "1a0b9025ab8a13e7dceafe3956dbcfe21835259363763262e08417684a5c1bb7",
  "pages/rosewood-application-sign-v6.js": "37e6bcba94a1db59906abdfbf096cb45bdeda702a5973f35a751bf69094e0ff4",
  "pages/rosewood-application-sign-v6.css": "ed34d10e52ef688f3c58ab9464c66528e7095f378fd74e9f090af8e04c3e403a",
  "pages/rosewood-enrolment-policies-v6.js": "8bf2abedcf2b9aa70e6ff55b3d837a96604dc06784d8f46b68b637056a4ce095",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.docx": "e4f59b3928a36f98dc38392ca33ddef599bdca4be7c84eefa6a23dac5d91ca2a",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.pdf": "6b2d99d805ca87c71c4a774d07320786517b023ca6a82421fe18d060a6dd2f3d",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.docx": "042abe1f25ccd8acfc640365ca3cfc4aaa5eb6ea5b25576e5d407e0d7778066f",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.pdf": "88d011503e2184130d1a33ee3d6a074cd5d192ccf1da3a3f0a8a4700d2ce3097",
  "pages/rosewood-policies/privacy-policy-rosewood-college.docx": "f0cde7768b7ab470a41f95885f409797aacb9f3154cc2e58332144aaa6f26823",
  "pages/rosewood-policies/privacy-policy-rosewood-college.pdf": "cb7fa03cd8be070c3b31a6d48e1498f18a36b73f327d6d03bda5efc1bf348b99"
});

const eoi2026v6 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.6",
  schemaVersion: V6_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js17-css11-contact-permission",
    frontendAssetHashes: v6FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v5.contract
});

const application2026v6 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.6",
  schemaVersion: V6_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js17-css11-contact-permission",
    frontendAssetHashes: v6FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    ...application2026v5.contract,
    contactPermission: {
      field: "app_guardian_{index}_permission",
      values: ["Yes, the school may contact this person", "No, do not contact this person"],
      explicit: true,
      signatureRequestSuppressedWhenProhibited: true
    },
    conditionalRules: [
      ...application2026v5.contract.conditionalRules,
      { when: { field: "app_guardian_{index}_permission", equals: "Yes, the school may contact this person" }, required: ["app_guardian_{index}_email", "application_additional_signature_later"] },
      { when: { field: "app_guardian_{index}_permission", equals: "No, do not contact this person" }, required: ["application_one_signature_reason"] }
    ]
  }
});

const v7FrontendAssetHashes = freeze({
  "pages/rosewood-enrolment-v5.css": "ca05a7270013368efe0e13bb39c8417518e13430372f926b5959fe0b6e1fe881",
  "pages/rosewood-enrolment-v6.html": "d3e331337807ed5dacdb324819fcb95eef526ab865ebbc40c371b0128c856451",
  "pages/rosewood-enrolment-v6.js": "e674b1e858739b6234abc3a03b271fce1884bb62cd624b41633cfb6f454adbce",
  "pages/rosewood-enrolment-v6.css": "1dc83d8926142bed0a12e4e18ea81ab6d3c7f659c6658de2cb8fd9c1ec799be5",
  "pages/rosewood-enrolment-languages.js": "7dccdcbdef9a218290de171bb55c19354bfdb3b6821b86cf139854ca8e68d273",
  "pages/rosewood-enrolment-admin-v6.html": "d12ce354ede41811e001ef9476fd2af071e7be5920c6fea98d394caba33385e8",
  "pages/rosewood-enrolment-admin-v6.js": "51978e9825e5b0e3e88b27fa6f7505f496030cbb7c4d804c027d2fefdf12bd72",
  "pages/rosewood-enrolment-admin-v6.css": "85d0cb251ea6e467be6d068ebf7d15f18c8b3fb7f919c36a26050bfbee83f19f",
  "pages/rosewood-application-sign-v6.html": "ac7fa672b95755b08cb177bc2187d6c9364ed437bc795b775a1a3a9f5af262cc",
  "pages/rosewood-application-sign-v6.js": "35ac3e7e6886f4f7cb561c909b2e401e2356ef709e699b5017dc8b469855cb4a",
  "pages/rosewood-application-sign-v6.css": "ed34d10e52ef688f3c58ab9464c66528e7095f378fd74e9f090af8e04c3e403a",
  "pages/rosewood-enrolment-policies-v6.js": "8bf2abedcf2b9aa70e6ff55b3d837a96604dc06784d8f46b68b637056a4ce095",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.docx": "e4f59b3928a36f98dc38392ca33ddef599bdca4be7c84eefa6a23dac5d91ca2a",
  "pages/rosewood-policies/enrolment-policy-rosewood-college.pdf": "6b2d99d805ca87c71c4a774d07320786517b023ca6a82421fe18d060a6dd2f3d",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.docx": "042abe1f25ccd8acfc640365ca3cfc4aaa5eb6ea5b25576e5d407e0d7778066f",
  "pages/rosewood-policies/enrolment-procedure-rosewood-college.pdf": "88d011503e2184130d1a33ee3d6a074cd5d192ccf1da3a3f0a8a4700d2ce3097",
  "pages/rosewood-policies/privacy-policy-rosewood-college.docx": "f0cde7768b7ab470a41f95885f409797aacb9f3154cc2e58332144aaa6f26823",
  "pages/rosewood-policies/privacy-policy-rosewood-college.pdf": "cb7fa03cd8be070c3b31a6d48e1498f18a36b73f327d6d03bda5efc1bf348b99"
});

const eoi2026v7 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.7",
  schemaVersion: V7_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js18-css12-form-v7",
    frontendAssetHashes: v7FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v6.contract
});

const application2026v7 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.7",
  schemaVersion: V7_SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js18-css12-form-v7",
    frontendAssetHashes: v7FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_V7_STATIC_FIELDS,
    requiredFields: APPLICATION_V7_REQUIRED_FIELDS,
    repeatedGroups: application2026v6.contract.repeatedGroups,
    contactPermission: application2026v6.contract.contactPermission,
    conditionalRules: [
      { when: { field: "student_religion", equals: "Other" }, required: ["student_religion_other"] },
      { when: { field: "current_school", equals: "Other" }, required: ["current_school_other"] },
      { when: { field: "previous_school_attended", equals: "Yes" }, required: ["previous_school_name", "previous_school_year_level"] },
      { when: { field: "interrupted_schooling", equals: "Yes" }, required: ["interrupted_schooling_details"] },
      { when: { field: "future_siblings", equals: "Yes" }, required: ["future_sibling_count"] },
      { when: { field: "australian_citizen", equals: "No" }, required: ["residency_evidence"] },
      { when: { field: "formal_assessment", equals: "Yes" }, required: ["formal_assessment_details", "formal_assessment_report"] },
      { when: { field: "additional_needs", equals: "Yes" }, required: ["need_categories"] },
      { when: { field: "healthcare_card", equals: "Yes" }, required: ["student_healthcare_number", "student_healthcare_expiry"] },
      ...application2026v6.contract.conditionalRules.slice(-2)
    ]
  }
});

const v8FrontendAssetHashes = freeze({
  ...v7FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "f3a372080e6c6eabf08ae32255d1e0e03be84628bd7287aa6b6ef6f22255a14d",
  "pages/rosewood-enrolment-v6.js": "08f3c3024415a9271159399b01d88fab63c99219a68d1865a5a45bb96fea4d29",
  "pages/rosewood-enrolment-v6.css": "2b7e8f95dfd32329f719271e722c49c5edeb922e5eba8fd61ad0ba67f5b15e20"
});

const eoi2026v8 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.8",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js19-css13-form-v8",
    frontendAssetHashes: v8FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v7.contract
});

const application2026v8 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.8",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js19-css13-form-v8",
    frontendAssetHashes: v8FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    fieldPrefixes: APPLICATION_FIELD_PREFIXES,
    staticFields: APPLICATION_V8_STATIC_FIELDS,
    requiredFields: APPLICATION_V8_REQUIRED_FIELDS,
    optionalSurveyFields: APPLICATION_SURVEY_FIELDS,
    retiredInterfaceFields: ["previous_school_attended", "previous_school_name", "previous_school_year_level"],
    repeatedGroups: application2026v7.contract.repeatedGroups,
    contactPermission: application2026v7.contract.contactPermission,
    conditionalRules: application2026v7.contract.conditionalRules.filter(rule => rule.when?.field !== "previous_school_attended")
  }
});

const v9FrontendAssetHashes = freeze({
  ...v8FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "e30fed23f1291ce61a151627c27f17110fdfb076d18140f015c4d873280bde05",
  "pages/rosewood-enrolment-v6.js": "785d9bcbea60ff4e67e774c899346c89e056d913d1631f79bc88e0e809241f85",
  "pages/rosewood-enrolment-v6.css": "f8d821e159ea55d77ce03d8e00cd4e3fc3d2f6a606bbb9f2c3c618facb2dff22"
});

const eoi2026v9 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.9",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js20-css14-form-v9",
    frontendAssetHashes: v9FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v8.contract
});

const application2026v9 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.9",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-08",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js20-css14-form-v9",
    frontendAssetHashes: v9FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v8.contract
});

const v10FrontendAssetHashes = freeze({
  ...v9FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.js": "b06e9625b0ef26560243fdc72efa27414bc2314d555b2dd1210e292fd6bdfdb4"
});

const eoi2026v10 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.10",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-09",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js21-css14-form-v10",
    frontendAssetHashes: v10FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v9.contract
});

const application2026v10 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.10",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-09",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js21-css14-form-v10",
    frontendAssetHashes: v10FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v9.contract
});

const v11FrontendAssetHashes = freeze({
  ...v10FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.js": "5cba48f5b6479c91302b6b74f60b57cdbbad86147bf00ed3f31f040e7c8e8b27"
});

const eoi2026v11 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.11",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-13",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js22-css14-form-v11",
    frontendAssetHashes: v11FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v10.contract
});

const application2026v11 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.11",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-13",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js22-css14-form-v11",
    frontendAssetHashes: v11FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v10.contract
});

const v12FrontendAssetHashes = freeze({
  ...v11FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "b8c2485d84726ed730b29647fea6b783f146c78c2d5a242666ac7c8533ab51c8",
  "pages/rosewood-enrolment-v6.js": "ed7d2d2cfd2c1708c7c33a1f463d677a9c464b4046fbbd3aed67fe831955268c",
  "pages/rosewood-enrolment-v6.css": "552c6f5c70b9027c3858d64982920a03137347788be1af802749caab9a939bd1"
});

const eoi2026v12 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.12",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-14",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js23-css15-form-v12",
    frontendAssetHashes: v12FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v11.contract
});

const application2026v12 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.12",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-14",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js23-css15-form-v12",
    frontendAssetHashes: v12FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v11.contract
});

const v13FrontendAssetHashes = freeze({
  ...v12FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "7a0b03851fd371997c459b2552a4b7201f4f11891b18d3862f996fd79396d25c",
  "pages/rosewood-enrolment-v6.js": "8224a86b88e2808bddb6c836a434e41e770288394145f9a719e1e57cc0f1ea07"
});

const eoi2026v13 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.13",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-14",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js24-css15-form-v13",
    frontendAssetHashes: v13FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v12.contract
});

const application2026v13 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.13",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-14",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js24-css15-form-v13",
    frontendAssetHashes: v13FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v12.contract
});

const v14FrontendAssetHashes = freeze({
  ...v13FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "11a50c0c1a42214997b0b844c90e9c87bd2a3c6e1ca922f983622ba2eedb84a7",
  "pages/rosewood-enrolment-v6.js": "b40860aaa9c96a70879c684fcaed18889082d573a7fb0a62eaab5eb5f6f4ea22",
  "pages/rosewood-enrolment-v6.css": "ad64b038c8d9803bf48ba93e7e37896f78c72c4828efaeab95309a29a3d3643d"
});

const eoi2026v14 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.14",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-15",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js25-css16-form-v14",
    frontendAssetHashes: v14FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v13.contract
});

const application2026v14 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.14",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-15",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js25-css16-form-v14",
    frontendAssetHashes: v14FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: {
    ...application2026v13.contract,
    requiredFields: APPLICATION_V14_REQUIRED_FIELDS
  }
});

const v15FrontendAssetHashes = freeze({
  ...v14FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "87b622dec1164b5a49ee1c9cdbfafb8e492a2f1b09fb3d7dc8698ba1dd794541",
  "pages/rosewood-enrolment-v6.js": "ddcd2f7132c18e61db98b54ad734d2bda9f062f08f0837a083023a543648c951"
});

const eoi2026v15 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.15",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-16",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js26-css16-form-v15",
    frontendAssetHashes: v15FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v14.contract
});

const application2026v15 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.15",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-16",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js26-css16-form-v15",
    frontendAssetHashes: v15FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v14.contract
});

const v16FrontendAssetHashes = freeze({
  ...v15FrontendAssetHashes,
  "pages/rosewood-application-sign-v6.html": "bfd0d16607e625ca8cf569fe0868c92bfe32bb6089115eb3b2a65dd2b1034499",
  "pages/rosewood-application-sign-v6.js": "78cc1c0a7d82eb7206db0f300cfde211064cf4ff8ee368d751bec989690f3e2e",
  "pages/rosewood-enrolment-v6.html": "e21bd4e7c1dd44bcf1f16edbd059708199afa165184525486bb8ee13dd421c7d",
  "pages/rosewood-enrolment-v6.js": "e9197bb4d883ca31cda76a48d42dcfe28cb8d5dc91a5993040c4ce5a9c8233f8"
});

const application2026v16 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.16",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-23",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js27-css16-form-v16-sign5",
    frontendAssetHashes: v16FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v15.contract
});

const v17FrontendAssetHashes = freeze({
  ...v16FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "5f2f23b986efc2d687652a8a03bef0e7fc9ec13bb133800fe2956c6f229ce4e8",
  "pages/rosewood-enrolment-v6.js": "193e720bdc4b38629cd34b11146ac0b3dc2f7ab14e2ff88c68a0d0f79206702b",
  "pages/rosewood-enrolment-admin-v6.html": "89b4e9db8c2c749eece1afb0bcff2f4661f9b67339c5adaaef006a7c6ea32a51",
  "pages/rosewood-enrolment-admin-v6.js": "47181aa885f710f6ef87549609ef8e395721c1c52b983b24bf41a3d8510980f7"
});

const eoi2026v16 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.16",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-25",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js28-css16-admin7-renew-access",
    frontendAssetHashes: v17FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v15.contract
});

const application2026v17 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.17",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-25",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js28-css16-form-v17-sign5-admin7-renew-access",
    frontendAssetHashes: v17FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v16.contract
});

const v18FrontendAssetHashes = freeze({
  ...v17FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "baf905dbcaeb031b7c73dc88fc93bb6cfb92dd9dd50378f175f6b0968bd920f1",
  "pages/rosewood-enrolment-v6.js": "80150d4fe25fd0423ce5b67e38895ca8e43dd270c559b412392f27b734bdf1d4",
  "pages/rosewood-enrolment-admin-v6.html": "d79d3b5b9b8fa758ce9eaf6bbe08f7e38c6254f124d7b439888b4698e361cd94",
  "pages/rosewood-enrolment-admin-v6.js": "8f5468b1e32a968c52e23c19f51966e7b02e1ac0178994dc26bec8f69cf91dc1",
  "pages/rosewood-enrolment-admin-v6.css": "8bc03a1f00d5eea969d25854fca5e84db8fdeeb48372563c4f4728bbbf411efd"
});

const eoi2026v17 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.17",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-26",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js29-css16-admin8-public-request",
    frontendAssetHashes: v18FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v16.contract
});

const application2026v18 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.18",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-26",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js29-css16-form-v18-sign5-admin8-public-request",
    frontendAssetHashes: v18FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v17.contract
});

const v19FrontendAssetHashes = freeze({
  ...v18FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "8fd138d88eb16875f967271418630108813e9d6b20479fed5b29c4827ee23ab5",
  "pages/rosewood-enrolment-v6.js": "339324408e414f956ef4cc23d607fdf5cef8e05d2164156dc586444f947893c8",
  "pages/rosewood-enrolment-admin-v6.html": "db8c2c5a0f9460f9739ef23f1655d7f279e2873fdaa6ec0548a96e9f49f23fee",
  "pages/rosewood-enrolment-admin-v6.js": "982b4d80c539343bce126784f9e0271a9f6a6e44469149f09cb10a87541ecc7d",
  "pages/rosewood-enrolment-admin-v6.css": "1a4c7c3284ff7ed435214b8781074cd122251f869afccc6732d8244aa1cbd812"
});

const eoi2026v18 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.18",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js30-css16-admin9-enrolment-planning",
    frontendAssetHashes: v19FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v17.contract
});

const application2026v19 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.19",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js30-css16-form-v19-sign5-admin9-enrolment-planning",
    frontendAssetHashes: v19FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v18.contract
});

const v20FrontendAssetHashes = freeze({
  ...v19FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "451d919557782cd7273d59dea9b3a3b04eeb7540456f46fd7e18e3988a55367d",
  "pages/rosewood-enrolment-v6.js": "8fe8b88997eb081b4bedc9a4f2cd7a5a6bc5d2ea77625c7df87a1c731316ec8c",
  "pages/rosewood-enrolment-admin-v6.html": "7af5ef6737d8d87b5f22ea80fcaa61122a353d1f44dc7098567c803cdb7e14c3",
  "pages/rosewood-enrolment-admin-v6.js": "6e42958b0ae0116ecf137977ee05b107e8298822b91389b7a3506f0409aebbb1",
  "pages/rosewood-enrolment-admin-v6.css": "3a0cb46556118e58ceda2658d09cb9ea7fd5fe6778b3e018d979060b4d3f3770"
});

const eoi2026v19 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.19",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js31-css16-admin10-admissions-overview",
    frontendAssetHashes: v20FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v18.contract
});

const application2026v20 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.20",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js31-css16-form-v20-sign5-admin10-admissions-overview",
    frontendAssetHashes: v20FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v19.contract
});

const v21FrontendAssetHashes = freeze({
  ...v20FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "02b7c245de27b4f198aacc08b334e83a2d883da733cd27fc61f9dd65fd55a830",
  "pages/rosewood-enrolment-v6.js": "c809ac81531b497567ea12c99e9195d31e5eb412c41877a7c92bd05246ba6bed",
  "pages/rosewood-enrolment-admin-v6.html": "969f59a9010b82337199bd3c5bb32252722f63865e1ebe5df1b457e2d89a3b3e",
  "pages/rosewood-enrolment-admin-v6.js": "665f63e444a2268dde385b698c237f7b4f6ed52b579608e9d0b06c26748a812e",
  "pages/rosewood-enrolment-admin-v6.css": "2b14a16a3e42cb7675487827c8b0ed269e277cbabf0ea337ec4479127d4f986f"
});

const eoi2026v20 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.20",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js32-css16-admin11-planning-contact-context",
    frontendAssetHashes: v21FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v19.contract
});

const application2026v21 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.21",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js32-css16-form-v21-sign5-admin11-planning-contact-context",
    frontendAssetHashes: v21FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v20.contract
});

const v22FrontendAssetHashes = freeze({
  ...v21FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "059ba50eb347633e61c03f8cad7fccf36f10bdbe6a82ae8a08fec0102de76a31",
  "pages/rosewood-enrolment-v6.js": "d85baa700f43ec78ad61ba1a469790d345f59ebe1122d0f7d89c677ee31675d2",
  "pages/rosewood-enrolment-admin-v6.html": "d349737011fe4e33427a4a25e26c198f73d0fd514dce10f9d751b911f17c4c98",
  "pages/rosewood-enrolment-admin-v6.js": "94096793ef7c19649649a3aba716aead7c11bf5d3003a534b45f66e22c0ded4f",
  "pages/rosewood-enrolment-admin-v6.css": "5adaa35ca8a6ca763c5497c069b6fc0fc6b524061a4a2105bbf0b9d53fe91381"
});

const eoi2026v21 = complete({
  workflow: "eoi",
  formVersion: "rosewood-eoi-2026.21",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi",
    frontendRelease: "v6-js33-css16-admin12-planning-test-category-sort",
    frontendAssetHashes: v22FrontendAssetHashes,
    validator: "schema.mjs#validateEoi"
  },
  contract: eoi2026v20.contract
});

const application2026v22 = complete({
  workflow: "application",
  formVersion: "rosewood-application-2026.22",
  schemaVersion: SCHEMA_VERSION,
  releasedAt: "2026-08-27",
  source: {
    frontend: "pages/rosewood-enrolment-v6.html?workflow=application",
    frontendRelease: "v6-js33-css16-form-v22-sign5-admin12-planning-test-category-sort",
    frontendAssetHashes: v22FrontendAssetHashes,
    validator: "schema.mjs#validateApplicationForSubmission"
  },
  contract: application2026v21.contract
});

const v23FrontendAssetHashes = freeze({
  ...v22FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.js": "3a29d8f5bb56e5d59846d00bcc33a3daffe962e6c91960c89076e5ec8c5d99fc",
  "pages/rosewood-enrolment-admin-v6.html": "9c2f6c7c8624bbf59a650dc010323dc0f7f0be43c8bdea1f05f3ad5d2ff48f04",
  "pages/rosewood-enrolment-admin-v6.js": "9b41a0f60d7784c43560c8433b9fb3e9df29b2f775d1e923ba249ad37c40ed27",
  "pages/rosewood-enrolment-admin-v6.css": "604ec269fe7654f182a0d9210cee956816a78acab9a9bba3b5a3b46eaa9f76a5",
  "pages/rosewood-enrolment-meeting-v1.html": "47aa2281f6de018dd6c0a20290e84ff5bce13e45671e808e513e7e0535d51867",
  "pages/rosewood-enrolment-meeting-v1.js": "d0a3d2f7ca292a48a75b032382898f0fd0365273088eebb1899dfd8aaebd8457",
  "pages/rosewood-enrolment-meeting-v1.css": "58d8fdc518dbdda892fab56dbd93322b8879ec145481d1719381235f78342ab8"
});

const eoi2026v22 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.22", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-08-30",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js34-admin13-case-management", frontendAssetHashes: v23FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v21.contract
});

const application2026v23 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.23", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-08-30",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js34-form-v23-admin13-case-management", frontendAssetHashes: v23FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v22.contract
});

const v24FrontendAssetHashes = freeze({
  ...v23FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "358db3c9ce709e9f1149779942d1572fd668436a9cec8b43f04be2c45aaf8aaf",
  "pages/rosewood-enrolment-v6.js": "5b002d4965ca07c405b1bbb9d55a5af9dc6961adcaa6f6f91d2cf3c8d9ea1243",
  "pages/rosewood-enrolment-admin-v6.html": "5dd9c5ee425604ec0489933b8ef23722e9af5e3dfacde883152d4b260ae1d3b4",
  "pages/rosewood-enrolment-admin-v6.js": "56192b10f1888e9fd09d2b74ea4641ff3818e2a831fbe041745b7c0f38edd3ab",
  "pages/rosewood-enrolment-admin-v6.css": "4f18914ad15a9ff37e65cb8612017cddaa5ae16212dd2888154bf9c12db06537"
});

const eoi2026v23 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.23", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-01",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js34-admin14-stable-review-document-preview", frontendAssetHashes: v24FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v22.contract
});

const application2026v24 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.24", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-01",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js34-form-v24-admin14-stable-review-document-preview", frontendAssetHashes: v24FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v23.contract
});

const v25FrontendAssetHashes = freeze({
  ...v24FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.html": "978e68665168109d95117988c0926d3f62b02e7b3d0ee872118e6c2c3d096dfd",
  "pages/rosewood-enrolment-v6.js": "c448b8e517660d32f969540151965f57fc09021c06f58bda4e48fb3715d9c279",
  "pages/rosewood-enrolment-admin-v6.html": "ead01a2435dba96fe1758e5afc495cdf243e15a396d88e5ea5e42c20a96d3df9",
  "pages/rosewood-enrolment-admin-v6.js": "e4194592543fa97686a8eee1d71c4fcd62361be570455958fedff5b2c01de4c3",
  "pages/rosewood-enrolment-admin-v6.css": "dc4a34e55977112eafd8507e6c899b3321cf4caed99ea30f369bc21be79fea5c",
  "pages/rosewood-enrolment-meeting-v1.html": "eaf4bbf3f560588851343ef912dd341ec7be1774fc7427c1a433e57c98e69970",
  "pages/rosewood-enrolment-meeting-v1.js": "7bb0e52e404990deff834f4d9457398832b9efd4c87764a396f728a1ce164510",
  "pages/rosewood-enrolment-meeting-v1.css": "a7a46f9a2697435ae58e0c76dcafa772cecf33091ed729be16e89b5217b79ce8"
});

const eoi2026v24 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.24", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-01",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js35-admin15-separated-communications-meetings", frontendAssetHashes: v25FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v23.contract
});

const application2026v25 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.25", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-01",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js35-form-v25-admin15-separated-communications-meetings", frontendAssetHashes: v25FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v24.contract
});

const v26FrontendAssetHashes = freeze({
  ...v25FrontendAssetHashes,
  "pages/rosewood-enrolment-admin-v6.html": "7b162938c0eb222f9b862fee0842e4846db5c897c98e1c42689b69239b3c0577",
  "pages/rosewood-enrolment-admin-v6.js": "d3601b0dc1f038150bd3712d67f6028792e1917547d38d2428c53131469c0ccd",
  "pages/rosewood-enrolment-admin-v6.css": "b504ff948e3b0ea5b75239017225795d63abb4da47dba7833c416dbc4ed83a47"
});

const eoi2026v25 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.25", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-02",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js35-admin16-cohort-planning", frontendAssetHashes: v26FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v24.contract
});

const application2026v26 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.26", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-02",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js35-form-v25-admin16-cohort-planning", frontendAssetHashes: v26FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v25.contract
});

const v27FrontendAssetHashes = freeze({
  ...v26FrontendAssetHashes,
  "pages/rosewood-enrolment-admin-v6.html": "e5252d7110043937ad2d24e23ebd2e8d7d3e91afe6c06f5ffc9773a5fdfe54ab",
  "pages/rosewood-enrolment-admin-v6.js": "97c172f12abdb5b03ef8ef0a0f2a7b95cf6b43e7839d29f36fc5800612affa3b",
  "pages/rosewood-enrolment-admin-v6.css": "27182afca4720756be69501dc34b52da882cd0c64f870f9909c561cf2a7a67d5"
});

const eoi2026v26 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.26", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-03",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js35-admin17-request-email-delivery", frontendAssetHashes: v27FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v25.contract
});

const application2026v27 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.27", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-03",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js35-form-v25-admin17-request-email-delivery", frontendAssetHashes: v27FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v26.contract
});

const v28FrontendAssetHashes = freeze({
  ...v27FrontendAssetHashes,
  "pages/rosewood-enrolment-v6.js": "2d1723814c4520d54b1f726660d7e2d06883fea023a0fdeca13e1f44e66e2ec2",
  "pages/rosewood-enrolment-admin-v6.html": "52f57ebf801309ca3ce6624326e0f5a8847cd16cc6170c9e052f5c165168c6fc",
  "pages/rosewood-enrolment-admin-v6.js": "0146be5795c5a1690751783883bb2eb95c70896c297e39e55457b83535146d1d",
  "pages/rosewood-enrolment-admin-v6.css": "efc086d3ec2e242a3a545232f054413595cc7b8fb03e40f4f90ba417bfcc3bfe"
});

const eoi2026v27 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.27", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-03",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js36-admin18-family-communications", frontendAssetHashes: v28FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v26.contract
});

const application2026v28 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.28", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-03",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js36-form-v25-admin18-family-communications", frontendAssetHashes: v28FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v27.contract
});

const v29FrontendAssetHashes = freeze({
  ...v28FrontendAssetHashes,
  "pages/rosewood-application-sign-v6.html": "299c8c6d0cf8984b5bb3421afad9b9ca1b47edda8064e11d56ea847ca5283d9b",
  "pages/rosewood-application-sign-v6.js": "60f915c44363bca1aa49f30bffa4fb66bd36fb2960fa96d7e8d936071a904ae3",
  "pages/rosewood-enrolment-v6.html": "1489e866fcf1a8f34a75ee65de7d15c1388f20f80c06ad3f2a52f6b079cc5c75",
  "pages/rosewood-enrolment-v6.js": "ea559506f9244b36558e058727025dff125ba8888b6485204ea32744ee9da9c8"
});

const eoi2026v28 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.28", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-16",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js37-sign6-completed-signing", frontendAssetHashes: v29FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v27.contract
});

const application2026v29 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.29", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-09-16",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js37-sign6-completed-signing", frontendAssetHashes: v29FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v28.contract
});

const v30FrontendAssetHashes = freeze({
  ...v29FrontendAssetHashes,
  "pages/rosewood-family-portal.js": "e877a7b9540c10a6b7e3cb0e2bab3934db2f2bce2977ecfa1e7ace21a6cfd1fe",
  "pages/rosewood-enrolment-offer-policy-reader.js": "b83854986aa469b8e08de5c657cfa16ad9e631d8e509fdb00d7508ca2033b2e6",
  "pages/rosewood-enrolment-acceptance-v1.css": "93cdea43dce679ed795194ce72f5e85c931dba9d9e547110b5ca110edb76a2dd",
  "pages/rosewood-enrolment-v6.html": "99a003c4fae515fcd3e621fb491c49a8fb7266569c2c5321d423c1dd0f9b689f",
  "pages/rosewood-enrolment-v6.js": "e2829d06eb50fb4e91d5a23ee4fe989c8aea9f01b1a1944c78034917bebdeb02",
  "pages/rosewood-enrolment-admin-v6.html": "b300ddcae854707910ef6e108d77a39dac864491eee38c47a9869e4a265beee0",
  "pages/rosewood-enrolment-admin-v6.js": "1902f494cae4b295701af83ff42e6b251b24efc107f7bbc1615e3624cea1defc",
  "pages/rosewood-enrolment-offer-terms-v1.js": "88c0baff019a01836ca5b7b868ef6ffdd95f4ad8a52ed8c557daff265a08eb3b",
  "pages/rosewood-enrolment-offer-v1.css": "cb43ffc066e434daab0724b15a477dce5b9cf87a530937224f3b4c014518c672",
  "pages/rosewood-enrolment-offer-v1.html": "cad6e00f2d607d40eaed137c8d5995372cbda1d1b61e4f6c4882987d99f8f1df",
  "pages/rosewood-enrolment-offer-v1.js": "0b9678ff50cbb6b0fd375120b0ddc204f187659071c32a541d392ce053088a53",
  "pages/rosewood-enrolment-offers-admin-v1.html": "69f0ba3ae34ca61d9a63c262ec2c08953e98d8a2382b9313113c35eb19ba57ab",
  "pages/rosewood-enrolment-offers-admin-v1.js": "4dad9982a0c569bc4fe081fa66a2cc15d7b9b871f2aad779cbb6a2651bac71b1",
  "pages/rosewood-enrolment-v5.css": "ca05a7270013368efe0e13bb39c8417518e13430372f926b5959fe0b6e1fe881",
  "pages/rosewood-enrolment-v6.css": "cbcaab23c01798ca068370e9ccbfed074a4cc2ab830c161bc446ce2a2f402d98",
  "pages/rosewood-enrolment-admin-v6.css": "efc086d3ec2e242a3a545232f054413595cc7b8fb03e40f4f90ba417bfcc3bfe",
});
const eoi2026v29 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.29", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js39-admin19-offer-acceptance", frontendAssetHashes: v30FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v28.contract
});
const application2026v30 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.30", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js39-admin19-offer-acceptance", frontendAssetHashes: v30FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v29.contract
});

const v31FrontendAssetHashes = freeze({
  ...v30FrontendAssetHashes,

  "pages/rosewood-enrolment-admin-v6.html": "a49ae3e06e7c7b0c46ede010b773d2099b25295e893b48dd722c3b27400ff4a4",
  "pages/rosewood-enrolment-offer-terms-v1.js": "ab10196308c1748a38aa38497020999b8095df11b256b1d0d8f74a7193a20b3a",
  "pages/rosewood-enrolment-offer-v1.html": "824a002ac41b7b895e7e8dec53245b45615814a765207678a7ff6712d4880f58",
  "pages/rosewood-enrolment-offer-v1.js": "3cc2e9e7496ce426e0d4c6be77a249cc1a0751331c95813276b4f1d81c422aad",
  "pages/rosewood-enrolment-offers-admin-v1.html": "fc9d5bd70ffc052c796237a24eaace8c69bf5cace63ccd4c6564edca2d085110",
  "pages/rosewood-enrolment-offers-admin-v1.js": "2cd8396a5beab882d9958090b8881812dc55183d908c5d4493fd89e2ddb212ac"
});
const eoi2026v30 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.30", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-admin20-offer-payment-later", frontendAssetHashes: v31FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v29.contract
});
const application2026v31 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.31", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-admin20-offer-payment-later", frontendAssetHashes: v31FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v30.contract
});

const v32FrontendAssetHashes = freeze({
  ...v31FrontendAssetHashes,

  "pages/rosewood-enrolment-admin-v6.html": "70c02ad8ac91915b4cc83eae34d8fcba09934b6db49a9dbc434655ea03766706",
  "pages/rosewood-enrolment-offer-terms-v1.js": "641a6328d6f4e4295845f5bdb9f88033adff4c3cf08a01869f22c392e01af0c7",
  "pages/rosewood-enrolment-offer-v1.html": "893f70015a28b91329a244983eab0184bbc1c1447c7951f2e4752ead578df4d2",
  "pages/rosewood-enrolment-offer-v1.js": "660e092e6f584765e6395588a851b95522a1b8b4d8fe0b5c4453604d97592f3c",
  "pages/rosewood-enrolment-offers-admin-v1.html": "a023412c72169457c7735c666af21b462a9822bbb892441aa60e346f5eac0734",
  "pages/rosewood-enrolment-offers-admin-v1.js": "9aecad5ee42ef26ed24add3c032c3aea9eefc3b361352ec3629393ced8ff2072"
});
const eoi2026v31 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.31", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-admin21-offer-no-deadlines", frontendAssetHashes: v32FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v30.contract
});
const application2026v32 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.32", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-admin21-offer-no-deadlines", frontendAssetHashes: v32FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v31.contract
});

const v33FrontendAssetHashes = Object.freeze({ ...v32FrontendAssetHashes,
  "pages/rosewood-enrolment-admin-v6.html": "32577d6eb0585586ac41c5c941604ce5e28b859feb9601be2eeef0cedc951fab",
  "pages/rosewood-family-portal.js": "e877a7b9540c10a6b7e3cb0e2bab3934db2f2bce2977ecfa1e7ace21a6cfd1fe",
  "pages/rosewood-enrolment-offer-terms-v1.js": "641a6328d6f4e4295845f5bdb9f88033adff4c3cf08a01869f22c392e01af0c7",
  "pages/rosewood-enrolment-offer-v1.html": "162476d5fbbec2e8e31ea01d905388031dc6979f67fef4db335e0719f785ba14",
  "pages/rosewood-enrolment-offer-v1.js": "264e6322dcbb2b7778303ab6569a73450bee36e15a19fbf650a55dabb2621a94",
  "pages/rosewood-enrolment-offers-admin-v1.html": "afd7fdd53d5e9dfa6215dc0171f26e5b57b14e07e67f2d85b20870dfdd37ad52",
  "pages/rosewood-enrolment-offers-admin-v1.js": "79c4af93912efc79ab762b48e2b3221ef7fb54d10c8783286de1b87ed6ac6283",
  "pages/rosewood-enrolment-offer-policy-reader.js": "b83854986aa469b8e08de5c657cfa16ad9e631d8e509fdb00d7508ca2033b2e6"
});
const eoi2026v32 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.32", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-admin22-offer-signing-arrangements", frontendAssetHashes: v33FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v31.contract
});
const application2026v33 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.33", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-admin22-offer-signing-arrangements", frontendAssetHashes: v33FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v32.contract
});

const v34FrontendAssetHashes = Object.freeze({ ...v33FrontendAssetHashes,
  "pages/rosewood-enrolment-offer-v1.js": "25f454b1b02cee07e8f6c9d9fb6c1d9068f9a7c407d09be7c3dd4cc7a55401ff",
  "pages/rosewood-enrolment-offer-v1.html": "e5724d41c0dafbe111c5671f13573ecc3a5f6ed924dd83531c7bd7204a1bc042"
});
const eoi2026v33 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.33", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-admin23-offer-portal-recovery", frontendAssetHashes: v34FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v32.contract
});
const application2026v34 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.34", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-admin23-offer-portal-recovery", frontendAssetHashes: v34FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v33.contract
});

const v35FrontendAssetHashes = Object.freeze({ ...v34FrontendAssetHashes,
  "pages/rosewood-enrolment-offer-v1.js": "0dd282d72fafd82b7cbe450ba9076fdccded1f88803c19dab8f8231f96ddb935",
  "pages/rosewood-enrolment-offer-v1.html": "e9c5fa3e8b6c521d668eb4af04bc89b302e84718098a181d3dac272f1a521b6a"
});
const eoi2026v34 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.34", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-admin24-signature-loading", frontendAssetHashes: v35FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v33.contract
});
const application2026v35 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.35", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-admin24-signature-loading", frontendAssetHashes: v35FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v34.contract
});

const v36FrontendAssetHashes = Object.freeze({ ...v35FrontendAssetHashes,
  "pages/rosewood-enrolment-offer-terms-v1.js": "17bbb0a97c682a4ad8d73c6293a09467bb273bdb3ebf1cabb5329e0b09e6e0bd",
  "pages/rosewood-enrolment-offer-v1.html": "7d063e3ed4cec666b015e8b1512d908407345a98632138a75bb4d71853c91f7f",
  "pages/rosewood-enrolment-v6.html": "bbba597f62559e60aba701132ab9fc975b3c8e72743d19da63043f9a5d0c121c",
  "pages/rosewood-enrolment-v6.js": "63d8b89970710f25fe1758f983a26f7fc5104e97d9b9ef34868a4f7f16e6efa7"
});
const eoi2026v35 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.35", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js40-founding-year-wording", frontendAssetHashes: v36FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v34.contract
});
const application2026v36 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.36", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js40-founding-year-wording", frontendAssetHashes: v36FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v35.contract
});

const v37FrontendAssetHashes = Object.freeze({ ...v36FrontendAssetHashes,
  "pages/rosewood-enrolment-offer-terms-v1.js": "7e2d326314ed18065295c0ff0b08a26255d7f01ce12a340c756889dd63fa1e73",
  "pages/rosewood-enrolment-offer-v1.html": "8d6a9dd9d59cc5d5187e643d4a2e3ba04b0ed4a9bcf32e0fd6e533d784a7a394",
  "pages/rosewood-enrolment-v6.html": "47765b080203c871058b2c3f62f2ccc0ff88b5b204a6cfe889f53b628602d1c0",
  "pages/rosewood-enrolment-v6.js": "900e7d9de521cf0823d37875b376e862b1b463bd52bae784e00c654d74f4d3a9"
});
const eoi2026v36 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.36", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js41-offer-acceptance-notifications", frontendAssetHashes: v37FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v35.contract
});
const application2026v37 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.37", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-08",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js41-offer-acceptance-notifications", frontendAssetHashes: v37FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v36.contract
});

const v38FrontendAssetHashes = Object.freeze({ ...v37FrontendAssetHashes,
  "pages/rosewood-enrolment-admin-v6.html": "e190ae873541fda57f4deea483f0ad4bc756098921dc2d365c018e689f7d262d",
  "pages/rosewood-enrolment-offers-admin-v1.html": "bc8321e01af457568ab34684ab90b8ea40f3e3c4ffb02167f2138fc45bd43ef6",
  "pages/rosewood-enrolment-offers-admin-v1.js": "0f5adcbf64877d102df4a1dda9be8b17ae6fd0b9fd9b037f79c022775728e067",
  "pages/rosewood-enrolment-offer-v1.css": "80d214e3832dec047e50f04f609a8ce3fd3d15d1ff6728f7278dc884642b3924",
  "pages/rosewood-enrolment-v6.html": "40e6a10598e7e6ed0b02b1dea897ab439ed7c79e43b39260df646e8ea3d54f78",
  "pages/rosewood-enrolment-v6.js": "affe6e5e40b7dcb4bacff4e2413634640a867549398a95e446de50baf3afcaab"
});
const eoi2026v37 = complete({
  workflow: "eoi", formVersion: "rosewood-eoi-2026.37", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-11",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=eoi", frontendRelease: "v6-js42-staff-offer-workspace", frontendAssetHashes: v38FrontendAssetHashes, validator: "schema.mjs#validateEoi" },
  contract: eoi2026v36.contract
});
const application2026v38 = complete({
  workflow: "application", formVersion: "rosewood-application-2026.38", schemaVersion: SCHEMA_VERSION, releasedAt: "2026-11-11",
  source: { frontend: "pages/rosewood-enrolment-v6.html?workflow=application", frontendRelease: "v6-js42-staff-offer-workspace", frontendAssetHashes: v38FrontendAssetHashes, validator: "schema.mjs#validateApplicationForSubmission" },
  contract: application2026v37.contract
});

const v40FrontendAssetHashes = Object.freeze({ ...v38FrontendAssetHashes,
  "pages/rosewood-enrolment-admin-v6.css": "2ef8b71f992feec0b8e4cabddc1400baeea88845b571b10d2d30b2eee81e5c7e",
  "pages/rosewood-enrolment-admin-v6.html": "9f33e1a17668855443c2319b9df649f34a19b4fa8214729b0c2158e655bb2c9c",
  "pages/rosewood-enrolment-admin-v6.js": "3c9e6533e9dc3d0e23ae01cae90fd75841c6ee1fc551486591f4b8af40b5ae89",
  "pages/rosewood-enrolment-v6.html": "02bef6d6348a9fb8e58fd83d968796d4f84a3a5d6e4d725c0f2ca6fc33b29f39",
  "pages/rosewood-enrolment-v6.js": "a55c16dc6daeb1376ce997ff0dd6063a28ffaa5a62c892aa9520316eeb819015"
});
const eoi2026v39 = complete({
  workflow: "eoi", schemaVersion: SCHEMA_VERSION, formVersion: CURRENT_FORM_VERSIONS.eoi, releasedAt: "2026-12-30",
  source: { ...eoi2026v37.source, frontendRelease: "v6-js44-new-intake", frontendAssetHashes: v40FrontendAssetHashes },
  contract: { ...eoi2026v37.contract, entryPolicy: ENTRY_POLICY }
});
const application2026v40 = complete({
  workflow: "application", schemaVersion: SCHEMA_VERSION, formVersion: CURRENT_FORM_VERSIONS.application, releasedAt: "2026-12-30",
  source: { ...application2026v38.source, frontendRelease: "v6-js44-new-intake", frontendAssetHashes: v40FrontendAssetHashes },
  contract: { ...application2026v38.contract, entryPolicy: ENTRY_POLICY }
});

export const FORM_DEFINITIONS = freeze({
  eoi: { [eoi2026v1.formVersion]: eoi2026v1, [eoi2026v2.formVersion]: eoi2026v2, [eoi2026v3.formVersion]: eoi2026v3, [eoi2026v4.formVersion]: eoi2026v4, [eoi2026v5.formVersion]: eoi2026v5, [eoi2026v6.formVersion]: eoi2026v6, [eoi2026v7.formVersion]: eoi2026v7, [eoi2026v8.formVersion]: eoi2026v8, [eoi2026v9.formVersion]: eoi2026v9, [eoi2026v10.formVersion]: eoi2026v10, [eoi2026v11.formVersion]: eoi2026v11, [eoi2026v12.formVersion]: eoi2026v12, [eoi2026v13.formVersion]: eoi2026v13, [eoi2026v14.formVersion]: eoi2026v14, [eoi2026v15.formVersion]: eoi2026v15, [eoi2026v16.formVersion]: eoi2026v16, [eoi2026v17.formVersion]: eoi2026v17, [eoi2026v18.formVersion]: eoi2026v18, [eoi2026v19.formVersion]: eoi2026v19, [eoi2026v20.formVersion]: eoi2026v20, [eoi2026v21.formVersion]: eoi2026v21, [eoi2026v22.formVersion]: eoi2026v22, [eoi2026v23.formVersion]: eoi2026v23, [eoi2026v24.formVersion]: eoi2026v24, [eoi2026v25.formVersion]: eoi2026v25, [eoi2026v26.formVersion]: eoi2026v26, [eoi2026v27.formVersion]: eoi2026v27, [eoi2026v28.formVersion]: eoi2026v28, [eoi2026v29.formVersion]: eoi2026v29, [eoi2026v30.formVersion]: eoi2026v30, [eoi2026v31.formVersion]: eoi2026v31, [eoi2026v32.formVersion]: eoi2026v32, [eoi2026v33.formVersion]: eoi2026v33, [eoi2026v34.formVersion]: eoi2026v34, [eoi2026v35.formVersion]: eoi2026v35, [eoi2026v36.formVersion]: eoi2026v36, [eoi2026v37.formVersion]: eoi2026v37, [eoi2026v39.formVersion]: eoi2026v39 },
  application: { [application2026v1.formVersion]: application2026v1, [application2026v2.formVersion]: application2026v2, [application2026v3.formVersion]: application2026v3, [application2026v4.formVersion]: application2026v4, [application2026v5.formVersion]: application2026v5, [application2026v6.formVersion]: application2026v6, [application2026v7.formVersion]: application2026v7, [application2026v8.formVersion]: application2026v8, [application2026v9.formVersion]: application2026v9, [application2026v10.formVersion]: application2026v10, [application2026v11.formVersion]: application2026v11, [application2026v12.formVersion]: application2026v12, [application2026v13.formVersion]: application2026v13, [application2026v14.formVersion]: application2026v14, [application2026v15.formVersion]: application2026v15, [application2026v16.formVersion]: application2026v16, [application2026v17.formVersion]: application2026v17, [application2026v18.formVersion]: application2026v18, [application2026v19.formVersion]: application2026v19, [application2026v20.formVersion]: application2026v20, [application2026v21.formVersion]: application2026v21, [application2026v22.formVersion]: application2026v22, [application2026v23.formVersion]: application2026v23, [application2026v24.formVersion]: application2026v24, [application2026v25.formVersion]: application2026v25, [application2026v26.formVersion]: application2026v26, [application2026v27.formVersion]: application2026v27, [application2026v28.formVersion]: application2026v28, [application2026v29.formVersion]: application2026v29, [application2026v30.formVersion]: application2026v30, [application2026v31.formVersion]: application2026v31, [application2026v32.formVersion]: application2026v32, [application2026v33.formVersion]: application2026v33, [application2026v34.formVersion]: application2026v34, [application2026v35.formVersion]: application2026v35, [application2026v36.formVersion]: application2026v36, [application2026v37.formVersion]: application2026v37, [application2026v38.formVersion]: application2026v38, [application2026v40.formVersion]: application2026v40 }
});

export function getFormDefinition(workflow, formVersion = CURRENT_FORM_VERSIONS[workflow]) {
  return FORM_DEFINITIONS[workflow]?.[formVersion] || null;
}

export function currentFormDefinition(workflow) {
  return getFormDefinition(workflow, CURRENT_FORM_VERSIONS[workflow]);
}

export function recordFormReference(record, workflow) {
  const formVersion = record?.formVersion || CURRENT_FORM_VERSIONS[workflow];
  const definition = getFormDefinition(workflow, formVersion);
  if (!definition) return { formVersion, formDefinitionHash: record?.formDefinitionHash || "", schemaVersion: record?.schemaVersion || "" };
  return {
    formVersion,
    formDefinitionHash: record?.formDefinitionHash || definition.definitionHash,
    schemaVersion: record?.schemaVersion || definition.schemaVersion
  };
}

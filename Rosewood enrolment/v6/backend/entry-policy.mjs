// The new intake only. Never derive a placement from DOB, a sibling, or a prior year.
export const ENTRY_POLICY = Object.freeze({
  firstYear: 2028,
  lastYear: 2047,
  levels: Object.freeze(["Foundation", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Year 6"]),
  dateOfBirth: "calendar date no later than today in Australia/Melbourne",
  placement: "explicit selection, no automatic progression"
});

export const OPENING_NOTICE = "Rosewood College intends to open in 2028 at its initial Cobblebank campus, from Prep to Year 6, subject to regulatory approvals, including VRQA registration, and campus readiness.";

export function entryYearAllowed(year, last = ENTRY_POLICY.lastYear) {
  return typeof year === "string" && /^20\d{2}$/.test(year) &&
    Number(year) >= ENTRY_POLICY.firstYear && Number(year) <= last;
}

export function previousIntake(year) {
  return typeof year === "string" && /^20\d{2}$/.test(year) && Number(year) < ENTRY_POLICY.firstYear;
}

export function entryErrors(values, workflow, now = new Date()) {
  const [year, level, dob] = workflow === "eoi"
    ? ["eoi_year", "eoi_level", "eoi_dob"]
    : ["entry_year", "entry_level", "student_dob"];
  const errors = [];
  if (values[year] && !entryYearAllowed(values[year])) errors.push(year + ":invalid");
  if (values[level] && !ENTRY_POLICY.levels.includes(values[level])) errors.push(level + ":invalid");
  const birth = values[dob];
  if (birth) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (typeof birth !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(birth) ||
        !Number.isFinite(Date.parse(birth)) || new Date(birth).toISOString().slice(0, 10) !== birth || birth > today) {
      errors.push(dob + ":invalid");
    }
  }
  return errors;
}

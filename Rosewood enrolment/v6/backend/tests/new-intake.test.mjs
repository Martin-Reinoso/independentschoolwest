import test from "node:test";
import assert from "node:assert/strict";
import { applicationComplete, withOpeningNotice } from "../email-templates.mjs";
import { mapEoiRow, studentRow, staffCohortForecast } from "../service.mjs";
import { currentFormDefinition, definitionHash, getFormDefinition } from "../form-definitions.mjs";
import { entryErrors } from "../entry-policy.mjs";

test("preceding live contracts remain pinned and new contracts hash without inherited hashes", () => {
  for (const [workflow, version, hash] of [["eoi", "rosewood-eoi-2026.37", "8f4c7e986aa66176e497e2e66d2890969c5a92f17d3ce231f071e44c4b4bf468"], ["application", "rosewood-application-2026.38", "f1c0b94898f51c54dd14346d26442c20112eb4f7fcfe04e4afd1419408749518"]]) {
    assert.equal(getFormDefinition(workflow, version).definitionHash, hash);
    const { definitionHash: actual, ...content } = currentFormDefinition(workflow);
    assert.equal(definitionHash(content), actual);
    assert.ok(Object.isFrozen(content.contract.entryPolicy.levels));
  }
});

test("Applications, EOIs and projections preserve specific years and levels without inferring progression", () => {
  const apps = [];
  for (const [entry_year, entry_level] of [["2027","Foundation"], ["2028","Year 6"], ["2029","Year 1"]]) {
    const app = { id: "synthetic-" + entry_year, values: { entry_year, entry_level } };
    const row = studentRow(app, app.values);
    const eoi = mapEoiRow({ values: { eoi_year: entry_year, eoi_level: entry_level } });
    for (const sheet of [row, eoi]) {
      assert.equal(sheet.entry_year, entry_year);
      assert.equal(sheet.entry_year_level, entry_level);
    }
    apps.push({ entryYear: entry_year, entryLevel: entry_level });
  }
  const forecast = staffCohortForecast(apps, [{ planningStatus: "possible", children: [
    { entryYear: "2028", entryLevel: "Year 6", linkedApplicationId: "synthetic-2028" },
    { entryYear: "2028", entryLevel: "Year 5" }
  ] }]);
  assert.equal(forecast.openingPotential, 2);
  assert.equal(forecast.totals.potentialTotal, 4);
  for (const entry_year of ["2028", "2047"]) assert.deepEqual(entryErrors({ entry_year, entry_level: "Year 6" }, "application"), []);
  for (const entry_year of ["2026", "2027", "2048", "2028x", ["2028"]]) assert.deepEqual(entryErrors({ entry_year }, "application"), ["entry_year:invalid"]);
});


test("new intake wording is restricted to new forms and keeps old family confirmations intact", () => {
  const msg = applicationComplete({ firstName: "Alex", studentName: "Sample", reference: "APP-TEST" });
  for (const version of [undefined, "rosewood-application-2026.38", "rosewood-eoi-2026.37"]) {
    assert.equal(withOpeningNotice(msg, version), msg);
  }
  for (const workflow of ["application", "eoi"]) {
    const updated = withOpeningNotice(msg, currentFormDefinition(workflow).formVersion);
    for (const body of [updated.text, updated.html]) {
      assert.match(body, /2028.*Cobblebank.*Prep to Year 6.*VRQA registration.*campus readiness/);
      assert.doesNotMatch(body, /2027/);
    }
  }
});

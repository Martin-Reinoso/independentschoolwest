# New applications and expressions of interest for 2028

30 December 2026 · Intake-only release based on `be47190`

Rosewood College will not open in 2027. It intends to open at its initial Cobblebank campus in 2028 from Prep to Year 6, subject to regulatory approvals including VRQA registration, and campus readiness. No commencement date is promised.

## Release boundary

- EOI `rosewood-eoi-2026.39` and Application `rosewood-application-2026.40` introduce an explicit intake policy. The intervening numbers were reserved for a broader unpublished review. All 75 published definition hashes are unchanged. The link request and community enquiry contracts remain at 2026.1.
- New applications require a deliberate entry year from 2028 through 2047 and a level from Foundation (Prep) through Year 6. No level is calculated from age. A real date of birth through Melbourne today is required at submission. The site links to the indicative fee schedule and calculator. No financial terms change.
- The EOI fields `eoi_year` and `eoi_level` and Application fields `entry_year` and `entry_level` remain the source of `entry_year` and `entry_year_level` on the existing EOIs and Student projections. No Google rebuild or new column. Staff can plan Year 6 and distinguish the 2028 pipeline from all-year totals including historic applicants. An estimate is not an accepted place.
- A new sibling has a separate current contract. A previous EOI can supply contact details without assigning a closed year or advancing the level. No family-wide migration. An invitation with no placement remains usable. During access the earlier upgrade path for very old unplaced drafts stops at Application 2026.38. Claiming a blank child record starts the current contract.
- An earlier recorded placement stays visible and cannot be silently changed by a browser save. Other draft questions and the prior submission path remain available. Existing signatures, portal handoff, contact permissions, signed evidence, invitation life, recovery and communication history are retained.
- Opening information accompanies newly generated intake emails. Staff previews including new applications use a separate reviewed template revision with the actual year and level per child. No historical copy is regenerated. Do not use prior-cohort interview or offer templates for new intake. No outreach or automatic resubmission is part of deployment.
- No change to approved offer agreement 2026.7, eligibility of earlier issued offers, letter, guardian signatures or PDF rendering. The existing offer engine is still limited to 2027. **Do not issue new offers through that legacy process.** A 2028 offer release is a separate decision. No automatic deferred entry, year-level change, conversion of a signed acceptance or transfer of payment arrangements.

## Verification and recovery

Use the locked Node 22 build, all backend tests, generated content check, local reference and public-data checks. Verify both mobile and desktop, real asset pins against the checked-out files, direct API validation, historical placement protection, sibling isolation, email copy and unmodified offer tests using synthetic records. Check the five GET-only production monitoring groups after deployment. Do not submit an application as a production probe.

Publish compatible static assets and coordinate the Lambda code-only update. Retain all stack parameters and resources. Verify health versions, email feedback configuration, schedules, alarms, backups and public asset hashes. The new intake requires no new IAM, secrets, storage, scheduler, financial or notification configuration.

Do not run migration, reminder, resend, expiry, backfill or projection rebuild scripts. If recovery is needed, preserve every form definition already used. Prefer a forward fix once new records exist. Never roll family data back to a prior snapshot, invalidate links or replay mail as part of code recovery.

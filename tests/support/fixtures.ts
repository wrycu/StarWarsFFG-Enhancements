/**
 * The system's test fixtures, which our specs build on.
 *
 * For now a straight re-export of tests/system - the module's own additions (cleanup of the
 * documents our UI flows create, module readiness checks, extra console allowances) land here.
 */
export { test, expect } from "../system/support/fixtures";

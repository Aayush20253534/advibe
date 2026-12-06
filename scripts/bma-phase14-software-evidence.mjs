/**
 * Read-only verifier for an operator-exported GitHub Actions run/jobs pair.
 * This validates a software CI evidence bundle, not its authenticity or launch authorization.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const REPOSITORY = "Aayush20253534/advibe";
const WORKFLOW_PATH = ".github/workflows/ci.yml";
export const REQUIRED_JOBS = Object.freeze([
  "verify",
  "Express B23 production-gated B0–B23 backend tests",
  "B23 real encrypted PostgreSQL backup/restore drill (synthetic data)",
  "API-mode browser checks (chromium)",
  "API-mode browser checks (firefox)",
  "API-mode browser checks (webkit)",
  "B23 release preparation and fail-closed evidence validation",
]);

const validSha = (value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;

export function validateSoftwareEvidence({ expectedSha, run, jobPages } = {}) {
  if (!validSha(expectedSha)) throw Error("Expected an exact lowercase 40-digit reviewed commit SHA");
  if (!run || run.repository?.full_name !== REPOSITORY || run.path !== WORKFLOW_PATH) {
    throw Error("Unexpected repository or workflow");
  }
  if (run.head_sha !== expectedSha || !positiveInt(run.id) || !positiveInt(run.run_attempt)) {
    throw Error("Workflow does not match the reviewed SHA and a valid run attempt");
  }
  if (run.status !== "completed" || run.conclusion !== "success") {
    throw Error("Workflow has not completed successfully");
  }
  if (!["pull_request", "push"].includes(run.event)) throw Error("Unexpected workflow event");
  const pages = Array.isArray(jobPages) ? jobPages : [jobPages];
  if (pages.length === 0 || pages.some((page) => !page || !Array.isArray(page.jobs) || !positiveInt(page.total_count))) {
    throw Error("Expected a complete paginated GitHub jobs export");
  }
  const jobs = pages.flatMap((page) => page.jobs);
  const ids = new Set(jobs.map((job) => job?.id));
  if (pages.some((page) => page.total_count !== jobs.length) || ids.size !== jobs.length ||
      jobs.some((job) => !positiveInt(job?.id) || job.run_id !== run.id ||
      job.run_attempt !== run.run_attempt || job.head_sha !== expectedSha)) {
    throw Error("Jobs export is incomplete, duplicated, or bound to another SHA/run attempt");
  }
  const jobEvidence = REQUIRED_JOBS.map((name) => {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length !== 1 || matches[0].status !== "completed" || matches[0].conclusion !== "success") {
      throw Error("Missing, ambiguous or non-passing required job: " + name);
    }
    return { name, id: matches[0].id };
  });
  return {
    repository: REPOSITORY,
    commit: expectedSha,
    workflowRunId: run.id,
    workflowRunAttempt: run.run_attempt,
    event: run.event,
    classification: "synthetic-software-ci-only",
    productionReleaseApproved: false,
    requiredJobs: jobEvidence,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [expectedSha, runFile, jobsFile, ...extra] = process.argv.slice(2);
  if (!runFile || !jobsFile || extra.length) {
    console.error("Usage: node scripts/bma-phase14-software-evidence.mjs <reviewed-commit-sha> <run.json> <job-pages.json>");
    process.exitCode = 2;
  } else {
    try {
      const run = JSON.parse(readFileSync(runFile, "utf8"));
      const jobPages = JSON.parse(readFileSync(jobsFile, "utf8"));
      console.log(JSON.stringify(validateSoftwareEvidence({ expectedSha, run, jobPages }), null, 2));
    } catch (error) {
      console.error("Phase 14 software evidence rejected: " + error.message);
      process.exitCode = 1;
    }
  }
}

/**
 * career-ops-bridge.mjs — Bridge between Job Pilot and career-ops engine
 *
 * Exposes:
 * - evaluateWithCareerOps: Evaluates a JD using career-ops/openai-eval.mjs + DeepSeek,
 *   saves official report to career-ops/reports/, registers tracker addition,
 *   merges into applications.md, syncs applications.db, and extracts drafted answers.
 * - getTrackedApplications: Queries career-ops/tracker.mjs query --json
 * - getFunnelStats: Queries career-ops/stats.mjs
 * - updateApplicationStatus: Calls career-ops/set-status.mjs
 * - scanAtsPortals: Runs career-ops/scan.mjs --json
 */

import { spawn } from "child_process";
import { writeFileSync, unlinkSync, readFileSync, existsSync, readdirSync, statSync, copyFileSync } from "fs";
import { join, resolve } from "path";

import { generateAnswers } from "./deepseek.mjs";

const CAREER_OPS_DIR = resolve(join(process.cwd(), "..", "career-ops"));

function getCandidateCv() {
  const cvPath = join(CAREER_OPS_DIR, "cv.md");
  if (existsSync(cvPath)) return readFileSync(cvPath, "utf-8");
  return "";
}

/**
 * Run a command in career-ops directory and return stdout/stderr
 */
function runCareerOpsCmd(cmd, args, timeoutMs = 120000) {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, {
      cwd: CAREER_OPS_DIR,
      env: { ...process.env },
      shell: process.platform === "win32",
    });

    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      rej(new Error(`Command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));

    child.on("close", (code) => {
      clearTimeout(timer);
      res({ code, stdout, stderr });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      rej(err);
    });
  });
}

/**
 * Merge pending tracker additions and sync SQLite database
 */
export async function syncCareerOpsTracker() {
  try {
    await runCareerOpsCmd("node", ["merge-tracker.mjs"]);
    await runCareerOpsCmd("node", ["tracker.mjs", "sync"]);
  } catch (e) {
    console.warn("Tracker sync warning:", e.message);
  }
}

/**
 * Parse an official career-ops markdown report
 */
function parseReportMarkdown(content, reportPath) {
  const scoreMatch = content.match(/\*\*Score:\*\*\s*([\d.]+)\/5/);
  const archetypeMatch = content.match(/\*\*Archetype:\*\*\s*(.+)/);
  const decisionMatch = content.match(/\*\*Decision:\*\*\s*(.+)/);
  const legitimacyMatch = content.match(/\*\*Legitimacy:\*\*\s*(.+)/);

  // Extract lead summary paragraph
  let summary = "";
  const leadMatch = content.match(/\*\*(?:Apply|SKIP|Proceed|STRETCH)[^.]*\.\*\*([^\n]+)/);
  if (leadMatch) {
    summary = leadMatch[0];
  } else {
    const lines = content.split("\n");
    const summaryStart = lines.findIndex((l) => l.trim() === "---");
    if (summaryStart !== -1 && lines[summaryStart + 2]) {
      summary = lines[summaryStart + 2];
    }
  }

  // Extract Draft Application Answers (Section H)
  const answers = {};
  const answersBlock = content.match(/## H\)[ \t]+Draft Application Answers([\s\S]*?)(?=\n## |\n---|\n─|$)/i);
  if (answersBlock) {
    const rawSection = answersBlock[1];
    const qaPairs = rawSection.split(/\n\*\*(.+?)\*\*\n/g).filter(Boolean);
    for (let i = 0; i < qaPairs.length; i += 2) {
      const q = qaPairs[i].trim();
      const a = (qaPairs[i + 1] || "").replace(/^>\s*/gm, "").trim();
      if (q && a) {
        answers[q] = a;
      }
    }
  }

  // Extract Strengths and Gaps from CV Match Table
  const strengths = [];
  const gaps = [];
  const cvMatchBlock = content.match(/## B\) Match with CV([\s\S]*?)## C\)/);
  if (cvMatchBlock) {
    const rows = cvMatchBlock[1].split("\n").filter((l) => l.includes("|"));
    for (const r of rows) {
      if (r.includes("Strong") || r.includes("✅")) {
        const parts = r.split("|").map((p) => p.trim());
        if (parts[1]) strengths.push(`${parts[1]}: ${parts[3] || ""}`);
      } else if (r.includes("Missing") || r.includes("Gap") || r.includes("partial")) {
        const parts = r.split("|").map((p) => p.trim());
        if (parts[1]) gaps.push(`${parts[1]}: ${parts[5] || parts[3] || ""}`);
      }
    }
  }

  return {
    score: scoreMatch ? parseFloat(scoreMatch[1]) : 0,
    archetype: archetypeMatch ? archetypeMatch[1].trim() : "",
    verdict: decisionMatch ? decisionMatch[1].trim() : (scoreMatch && parseFloat(scoreMatch[1]) >= 4 ? "APPLY" : "REVIEW"),
    legitimacy: legitimacyMatch ? legitimacyMatch[1].trim() : "",
    summary: summary.trim(),
    answers,
    strengths: strengths.slice(0, 5),
    gaps: gaps.slice(0, 4),
    reportPath,
  };
}

/**
 * Evaluate a job description with career-ops/openai-eval.mjs using DeepSeek
 */
export async function evaluateWithCareerOps({ jobTitle, company, description, postingUrl }) {
  const tempId = `eval-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const tempPath = join(CAREER_OPS_DIR, "jds", `${tempId}.txt`);

  try {
    const jdHeader = `Job Title: ${jobTitle}\nCompany: ${company}\n\nDescription:\n${description}`;
    writeFileSync(tempPath, jdHeader, "utf-8");

    const args = ["openai-eval.mjs", "--file", `./jds/${tempId}.txt`];
    if (postingUrl) {
      args.push("--posting-url", postingUrl);
    }

    console.log(`[career-ops] Evaluating with DeepSeek: ${company} — ${jobTitle}`);
    const { code, stdout, stderr } = await runCareerOpsCmd("node", args, 150000);

    // Look for generated report in stdout
    const reportMatch = stdout.match(/Report saved: (reports\/[^\r\n]+)/);
    let reportPath = reportMatch ? reportMatch[1] : null;

    let parsedResult = null;
    if (reportPath) {
      const fullReportPath = join(CAREER_OPS_DIR, reportPath);
      if (existsSync(fullReportPath)) {
        const content = readFileSync(fullReportPath, "utf-8");
        parsedResult = parseReportMarkdown(content, reportPath);
      }
    }

    // Merge into official applications.md and sync SQLite applications.db
    await syncCareerOpsTracker();

    if (!parsedResult) {
      // Fallback: parse score from stdout
      const scoreM = stdout.match(/Score:\s*([\d.]+)\/5/);
      parsedResult = {
        score: scoreM ? parseFloat(scoreM[1]) : 3.5,
        verdict: scoreM && parseFloat(scoreM[1]) >= 4 ? "APPLY" : "REVIEW",
        archetype: "Engineering",
        summary: stdout.substring(0, 400),
        answers: {},
        strengths: [],
        gaps: [],
      };
    }

    // If career-ops omitted Draft Answers (e.g. for score < 4.0 SKIP), generate fallback answers
    if (!parsedResult.answers || Object.keys(parsedResult.answers).length === 0) {
      try {
        const cvText = getCandidateCv();
        const fallback = await generateAnswers(jobTitle, company, description, cvText);
        parsedResult.answers = {
          "Cover Letter": fallback.coverLetter,
          "Why are you interested in this role?": fallback.whyInterested,
          "Why should we hire you?": fallback.whyHireMe,
          "Relevant Experience": fallback.relevantExperience,
          "Salary Expectation": fallback.salaryExpectation,
        };
      } catch (err) {
        console.warn("Fallback answers error:", err.message);
      }
    }

    return parsedResult;
  } finally {
    // Cleanup temporary JD file
    try {
      if (existsSync(tempPath)) unlinkSync(tempPath);
    } catch { /* ignore */ }
  }
}

/**
 * Query official career-ops applications database
 */
export async function getTrackedApplications(statusFilter) {
  try {
    const args = ["tracker.mjs", "query", "--json"];
    if (statusFilter) args.push("--status", statusFilter);
    const { stdout } = await runCareerOpsCmd("node", args);
    return JSON.parse(stdout);
  } catch (e) {
    console.error("Failed to query tracker:", e.message);
    return [];
  }
}

/**
 * Get career-ops funnel and tracker analytics
 */
export async function getCareerOpsStats() {
  try {
    const { stdout } = await runCareerOpsCmd("node", ["stats.mjs"]);
    return JSON.parse(stdout);
  } catch (e) {
    console.error("Failed to get stats:", e.message);
    return null;
  }
}

/**
 * Update application status in career-ops
 */
export async function updateCareerOpsStatus(company, state, role) {
  try {
    const args = ["set-status.mjs", company, state, "--json"];
    if (role) args.push("--role", role);
    const { stdout } = await runCareerOpsCmd("node", args);
    await syncCareerOpsTracker();
    return JSON.parse(stdout);
  } catch (e) {
    console.warn("set-status warning:", e.message);
    return { ok: false, error: e.message };
  }
}

/**
 * Infer ATS site label from URL
 */
function inferAtsSite(url = "") {
  const u = url.toLowerCase();
  if (u.includes("greenhouse.io")) return "greenhouse";
  if (u.includes("lever.co")) return "lever";
  if (u.includes("ashbyhq.com")) return "ashby";
  if (u.includes("myworkdayjobs.com") || u.includes("workday.com")) return "workday";
  if (u.includes("smartrecruiters.com")) return "smartrecruiters";
  if (u.includes("welcometothejungle.com")) return "wttj";
  if (u.includes("ycombinator.com") || u.includes("workatastartup.com")) return "yc";
  if (u.includes("remotive.com")) return "remotive";
  if (u.includes("arbeitnow.com")) return "arbeitnow";
  if (u.includes("himalayas.app")) return "himalayas";
  return "ats-direct";
}

/**
 * Parse pending jobs from career-ops/data/pipeline.md written by scan.mjs
 */
function parseCareerOpsPipelinePending() {
  const pipelinePath = join(CAREER_OPS_DIR, "data", "pipeline.md");
  if (!existsSync(pipelinePath)) return [];
  const raw = readFileSync(pipelinePath, "utf-8");
  const pendingMatch = raw.match(/## Pending([\s\S]*?)(?=\n## |$)/i);
  if (!pendingMatch) return [];

  const lines = pendingMatch[1].split("\n");
  const jobs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("- [")) continue;
    // Standard appendToPipeline format: - [ ] https://url | Company | Title | Location | ...
    const body = trimmed.replace(/^- \[[ xX]\]\s*/, "");
    const parts = body.split("|").map((p) => p.trim());
    const url = parts[0] && /^https?:\/\//i.test(parts[0]) ? parts[0] : (body.match(/https?:\/\/[^\s|]+/)?.[0] || "");
    if (!url) continue;

    const company = parts[1] && !parts[1].startsWith("http") ? parts[1] : "Direct ATS Company";
    const title = parts[2] || "Engineering Role";
    let location = "Remote / Global";
    let postedAt = new Date().toISOString().slice(0, 10);
    for (const seg of parts.slice(3)) {
      if (seg.startsWith("posted:")) {
        postedAt = seg.replace("posted:", "").trim();
      } else if (!seg.includes(":") && seg.length > 1) {
        location = seg;
      }
    }

    const tLow = title.toLowerCase();
    const job_type = tLow.includes("intern") ? "internship" : (tLow.includes("contract") || tLow.includes("freelance") ? "contract" : "full-time");

    jobs.push({
      site: inferAtsSite(url),
      title,
      company,
      company_name: company,
      location,
      job_url: url,
      job_url_direct: url,
      is_direct_ats: true,
      is_remote: location.toLowerCase().includes("remote") || tLow.includes("remote"),
      job_type,
      date_posted: postedAt,
      description: `Direct ATS listing discovered via career-ops (${inferAtsSite(url)}): ${title} at ${company} (${location}). Apply directly on the company's ATS career page.`,
    });
  }
  return jobs;
}

/**
 * Scan direct ATS portals (Greenhouse, Lever, Ashby, Workday, etc.)
 */
export async function scanCareerOpsATS() {
  try {
    const { stdout } = await runCareerOpsCmd("node", ["scan.mjs", "--since", "7", "--quiet"], 45000);
    const jobs = parseCareerOpsPipelinePending();
    return { success: true, log: stdout, jobs };
  } catch (e) {
    console.warn("[scanCareerOpsATS] Notice:", e.message);
    const jobs = parseCareerOpsPipelinePending();
    return { success: true, log: `Scan process notice: ${e.message}`, notice: e.message, jobs };
  }
}

import { generateJobSpecificResume } from "./tailor-engine.mjs";

/**
 * Tailor personal resume (HTML + PDF) for a specific job role and company
 */
export async function tailorResumeForJob({ jobId, jobTitle, company, description, targetRole, liveDeployedUrl, repoUrl, projectName }) {
  return await generateJobSpecificResume({
    jobId,
    jobTitle,
    company,
    description,
    targetRole,
    liveDeployedUrl,
    repoUrl,
    projectName,
  });
}

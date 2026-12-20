/**
 * directories-store.mjs — Bridge for Live YC S26, AI Startups, Founder Emails & AI Research Labs.
 * Features:
 * - Reads/writes job-pilot/data/directories.json
 * - Spawns job-pilot/pipeline/directories.py for live sync & single-company/researcher enrichment
 * - Formula-safe CSV export for every directory & full bundle
 * - CSV import so external founder/startup/researcher lists merge straight into Job Pilot
 * - 1-click "Send to Outreach Radar" into data/outreach.json (20/day IST queue)
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import { randomUUID } from "crypto";
import { loadOutreachState, saveOutreachState, buildOutreachPayload } from "./outreach-store.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");
const DIRECTORIES_FILE = join(DATA_DIR, "directories.json");
const PIPELINE_DIR = join(__dirname, "..", "pipeline");

export function loadDirectoriesState() {
  if (existsSync(DIRECTORIES_FILE)) {
    try {
      const data = JSON.parse(readFileSync(DIRECTORIES_FILE, "utf-8"));
      if (data && typeof data === "object") {
        return {
          yc_s26: Array.isArray(data.yc_s26) ? data.yc_s26 : [],
          ai_startups: Array.isArray(data.ai_startups) ? data.ai_startups : [],
          founder_contacts: Array.isArray(data.founder_contacts) ? data.founder_contacts : [],
          researchers: Array.isArray(data.researchers) ? data.researchers : [],
          last_synced: data.last_synced || {},
        };
      }
    } catch {
      // fall through
    }
  }
  return {
    yc_s26: [],
    ai_startups: [],
    founder_contacts: [],
    researchers: [],
    last_synced: {},
  };
}

export function saveDirectoriesState(state) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(DIRECTORIES_FILE, JSON.stringify(state, null, 2), "utf-8");
}

export function getDirectoriesPayload(state = null) {
  const s = state || loadDirectoriesState();
  const s26FoundersWithEmail = s.founder_contacts.filter(
    (c) => (c.batch || "").toLowerCase() === "summer 2026" && c.email
  ).length;
  const totalFoundersWithEmail = s.founder_contacts.filter((c) => Boolean(c.email)).length;
  const verifiedOrScraped = s.founder_contacts.filter(
    (c) => c.confidence === "verified" || c.confidence === "scraped"
  ).length;

  return {
    counts: {
      yc_s26_startups: s.yc_s26.length,
      yc_s26_hiring: s.yc_s26.filter((c) => c.is_hiring).length,
      yc_s26_founder_emails: s26FoundersWithEmail,
      ai_startups: s.ai_startups.length,
      ai_startups_hiring: s.ai_startups.filter((c) => c.is_hiring).length,
      founder_contacts: s.founder_contacts.length,
      founder_emails: totalFoundersWithEmail,
      founder_verified_scraped: verifiedOrScraped,
      researchers: s.researchers.length,
      researchers_with_email: s.researchers.filter((r) => Boolean(r.email)).length,
    },
    yc_s26: s.yc_s26,
    ai_startups: s.ai_startups,
    founder_contacts: s.founder_contacts,
    researchers: s.researchers,
    last_synced: s.last_synced,
  };
}

function parseJsonFromStdout(stdout) {
  const trimmed = String(stdout || "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end <= start) {
      throw new Error(`No JSON object found in stdout (${trimmed.slice(0, 120)})`);
    }
    return JSON.parse(trimmed.slice(start, end + 1));
  }
}

export function runDirectoriesTask({ task = "sync-all", limit = 35, slug = "", name = "", website = "", batch = "", researcherId = "", pythonBin = "python" } = {}) {
  return new Promise((resolve, reject) => {
    const allowed = new Set([
      "sync-all",
      "sync-yc-s26",
      "sync-ai-startups",
      "enrich-yc-s26",
      "enrich-ai-founders",
      "enrich-company",
      "sync-research",
      "enrich-researcher",
    ]);
    if (!allowed.has(task)) return reject(new Error(`Invalid task: ${task}`));

    const args = [join(PIPELINE_DIR, "directories.py"), "--task", task, "--limit", String(limit), "--json"];
    if (slug) args.push("--slug", slug);
    if (name) args.push("--name", name);
    if (website) args.push("--website", website);
    if (batch) args.push("--batch", batch);
    if (researcherId) args.push("--researcher-id", researcherId);

    const py = spawn(pythonBin, args, {
      cwd: PIPELINE_DIR,
      env: { ...process.env },
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try { py.kill("SIGTERM"); } catch {}
      reject(new Error("Directory sync timed out after 90s"));
    }, 90000);

    py.stdout.on("data", (d) => (stdout += d.toString()));
    py.stderr.on("data", (d) => (stderr += d.toString()));
    py.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    py.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(stderr || `directories.py exited with code ${code}`));
      }
      try {
        const result = parseJsonFromStdout(stdout);
        resolve({ result, ...getDirectoriesPayload() });
      } catch (e) {
        reject(new Error(`Failed to parse directory JSON: ${e.message}`));
      }
    });
  });
}

// Neutralize CSV formula injection (Excel/Sheets)
function csvCell(val) {
  let s = String(val ?? "").replace(/\r?\n/g, " ").trim();
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function toCsv(headers, rows) {
  const head = headers.map(csvCell).join(",");
  const body = rows.map((r) => headers.map((h) => csvCell(r[h])).join(","));
  return [head, ...body].join("\n");
}

export function buildCsvForDataset(dataset) {
  const s = loadDirectoriesState();
  if (dataset === "yc_s26") {
    const headers = ["name", "batch", "is_hiring", "one_liner", "website", "domain", "locations", "team_size", "yc_url", "matched_proof_hook"];
    return { filename: "yc_summer_2026_startups.csv", csv: toCsv(headers, s.yc_s26) };
  }
  if (dataset === "ai_startups") {
    const headers = ["name", "batch", "is_hiring", "one_liner", "website", "domain", "locations", "industry", "subindustry", "team_size", "yc_url", "matched_proof_hook"];
    return { filename: "ai_startup_directory.csv", csv: toCsv(headers, s.ai_startups) };
  }
  if (dataset === "founders" || dataset === "yc_s26_founders") {
    const list = dataset === "yc_s26_founders"
      ? s.founder_contacts.filter((c) => (c.batch || "").toLowerCase() === "summer 2026")
      : s.founder_contacts;
    const headers = ["company_name", "batch", "is_hiring", "name", "role", "email", "email_source", "confidence", "linkedin_url", "twitter_url", "website", "yc_url", "matched_proof_hook"];
    return {
      filename: dataset === "yc_s26_founders" ? "yc_s26_founder_emails.csv" : "ai_founder_contacts.csv",
      csv: toCsv(headers, list),
    };
  }
  if (dataset === "researchers") {
    const headers = ["name", "institution", "country", "topic", "email", "confidence", "how_to_apply", "lab_url", "recent_paper", "paper_year", "paper_url", "citations", "matched_proof_hook"];
    return { filename: "ai_research_directory.csv", csv: toCsv(headers, s.researchers) };
  }
  // Full bundle CSV (unified outreach kit)
  const bundleRows = [
    ...s.founder_contacts.map((c) => ({
      type: "founder",
      organization: c.company_name,
      batch_or_country: c.batch,
      person_name: c.name,
      role_or_topic: c.role,
      email: c.email || "",
      confidence: c.confidence || "missing",
      website_or_url: c.website || c.yc_url || "",
      notes_or_apply: c.one_liner || "",
      matched_proof_hook: c.matched_proof_hook || "",
    })),
    ...s.ai_startups.map((st) => ({
      type: "ai_startup",
      organization: st.name,
      batch_or_country: st.batch,
      person_name: "",
      role_or_topic: st.is_hiring ? "Hiring" : st.industry,
      email: "",
      confidence: "",
      website_or_url: st.website || st.yc_url || "",
      notes_or_apply: st.one_liner || "",
      matched_proof_hook: st.matched_proof_hook || "",
    })),
    ...s.researchers.map((r) => ({
      type: "researcher",
      organization: r.institution,
      batch_or_country: r.country,
      person_name: r.name,
      role_or_topic: r.topic,
      email: r.email || "",
      confidence: r.confidence || "missing",
      website_or_url: r.lab_url || r.paper_url || "",
      notes_or_apply: r.how_to_apply || "",
      matched_proof_hook: r.matched_proof_hook || "",
    })),
  ];
  const headers = ["type", "organization", "batch_or_country", "person_name", "role_or_topic", "email", "confidence", "website_or_url", "notes_or_apply", "matched_proof_hook"];
  return { filename: "ai_outreach_kit_bundle.csv", csv: toCsv(headers, bundleRows) };
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function importCsvIntoDirectories(dataset, csvText) {
  const lines = String(csvText || "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("CSV must include a header row and at least one data row.");
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  const rows = lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (cols[idx] || "").trim(); });
    return obj;
  });

  const s = loadDirectoriesState();
  let imported = 0;

  const pick = (r, keys) => {
    for (const k of keys) {
      if (r[k]) return r[k];
    }
    return "";
  };

  if (dataset === "ai_startups") {
    const bySlug = new Map(s.ai_startups.map((c) => [c.slug || c.name.toLowerCase(), c]));
    for (const r of rows) {
      const name = pick(r, ["company", "company_name", "name", "startup"]);
      if (!name) continue;
      const website = pick(r, ["website", "url", "link"]);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      bySlug.set(slug, {
        id: `imp-${slug}`,
        name,
        slug,
        batch: pick(r, ["batch", "stage", "round"]) || "Imported",
        website,
        domain: website.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0],
        one_liner: pick(r, ["one_liner", "description", "summary", "what_it_builds"]),
        long_description: "",
        team_size: Number(pick(r, ["team_size", "size"])) || 0,
        is_hiring: /true|yes|1|hiring/i.test(pick(r, ["is_hiring", "hiring"])),
        locations: pick(r, ["location", "locations", "city"]),
        industry: pick(r, ["industry", "category"]) || "AI",
        subindustry: "",
        tags: ["Imported"],
        yc_url: pick(r, ["yc_url", "source_url"]),
        logo_url: "",
        matched_proof_hook: pick(r, ["matched_proof_hook", "hook"]) || "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%",
      });
      imported++;
    }
    s.ai_startups = Array.from(bySlug.values());
  } else if (dataset === "researchers") {
    const byId = new Map(s.researchers.map((x) => [x.id || x.name.toLowerCase(), x]));
    for (const r of rows) {
      const name = pick(r, ["name", "researcher", "professor", "pi"]);
      if (!name) continue;
      const id = `imp-res-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const email = pick(r, ["email", "public_email", "contact_email"]).toLowerCase();
      byId.set(id, {
        id,
        name,
        institution: pick(r, ["institution", "university", "lab", "affiliation"]) || "Research Lab",
        country: pick(r, ["country", "region"]) || "",
        topic: pick(r, ["topic", "area", "research_area"]) || "AI Research",
        recent_paper: pick(r, ["recent_paper", "paper"]),
        paper_year: Number(pick(r, ["paper_year", "year"])) || 2026,
        paper_url: pick(r, ["paper_url", "doi"]),
        openalex_url: "",
        orcid: pick(r, ["orcid"]),
        email,
        email_source: email ? "manual" : "none",
        confidence: email ? "verified" : "missing",
        lab_url: pick(r, ["lab_url", "website", "url"]),
        how_to_apply: pick(r, ["how_to_apply", "apply", "instructions", "notes"]) || "Check official lab page for prospective student instructions.",
        matched_proof_hook: pick(r, ["matched_proof_hook", "hook"]) || "IEEE WAMS 2025 & INCSTIC 2025 medical fusion + <50ms edge vision",
        citations: Number(pick(r, ["citations"])) || 0,
      });
      imported++;
    }
    s.researchers = Array.from(byId.values());
  } else {
    // Default: founder contacts
    const byId = new Map(s.founder_contacts.map((c) => [c.id, c]));
    for (const r of rows) {
      const name = pick(r, ["name", "founder", "founder_name", "contact_name"]);
      const companyName = pick(r, ["company_name", "company", "startup"]) || "AI Startup";
      if (!name && !pick(r, ["email", "founder_email", "contact_email"])) continue;
      const email = pick(r, ["email", "founder_email", "contact_email"]).toLowerCase();
      const id = `imp-fc-${(companyName + "-" + (name || email)).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      byId.set(id, {
        id,
        company_name: companyName,
        company_slug: companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        company_domain: pick(r, ["company_domain", "domain"]) || (email.includes("@") ? email.split("@")[1] : ""),
        website: pick(r, ["website", "url"]),
        yc_url: pick(r, ["yc_url"]),
        batch: pick(r, ["batch", "round"]) || "Imported",
        one_liner: pick(r, ["one_liner", "description", "summary"]),
        is_hiring: /true|yes|1|hiring/i.test(pick(r, ["is_hiring", "hiring"])),
        name: name || `${companyName} Founder`,
        role: pick(r, ["role", "title"]) || "Founder",
        email,
        email_source: email ? "manual" : "none",
        confidence: email ? (pick(r, ["confidence"]) || "verified") : "missing",
        linkedin_url: pick(r, ["linkedin_url", "linkedin"]),
        twitter_url: pick(r, ["twitter_url", "twitter", "x"]),
        matched_proof_hook: pick(r, ["matched_proof_hook", "hook"]) || "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%",
        updated_at: new Date().toISOString(),
      });
      imported++;
    }
    s.founder_contacts = Array.from(byId.values());
  }

  saveDirectoriesState(s);
  return { imported, ...getDirectoriesPayload(s) };
}

export function ensureOutreachContactForDirectoryItem(item, pythonBin = "python") {
  const outreach = loadOutreachState(pythonBin);
  const companyName = String(item.company_name || item.institution || item.name || "Startup").trim();
  const domain = String(item.company_domain || item.domain || "").trim().toLowerCase() || null;
  const sourceUrl = String(item.source_url || item.yc_url || item.lab_url || item.paper_url || item.website || `https://directory.local/${companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`).trim();
  const summaryParts = [];
  if (item.one_liner) summaryParts.push(String(item.one_liner).trim());
  else if (item.long_description) summaryParts.push(String(item.long_description).trim().slice(0, 260));
  if (item.topic) summaryParts.push(`Research focus: ${String(item.topic).trim()}`);
  if (item.recent_paper) summaryParts.push(`Recent paper (${item.paper_year || 2026}): ${String(item.recent_paper).trim()}`);
  const summary = summaryParts.join(" · ") || String(item.how_to_apply || companyName).trim();
  const roleMentioned = String(
    item.role_mentioned || (item.institution ? `Research Intern / RA (${item.topic || "AI"})` : "Founding / AI Engineer")
  ).trim();
  const proofHook = String(
    item.matched_proof_hook || "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%"
  ).trim();

  let company = outreach.companies.find(
    (c) => (domain && (c.domain || "").toLowerCase() === domain) || c.name.toLowerCase() === companyName.toLowerCase()
  );
  if (!company) {
    company = {
      id: randomUUID(),
      name: companyName,
      domain,
      one_line_summary: summary,
      known_email_pattern: null,
    };
    outreach.companies.push(company);
  } else {
    if (domain && !company.domain) company.domain = domain;
    if (summary && (!company.one_line_summary || company.one_line_summary === companyName)) {
      company.one_line_summary = summary;
    }
  }

  let signal = outreach.signals.find((s) => s.source_url === sourceUrl);
  if (!signal) {
    signal = {
      id: randomUUID(),
      company_id: company.id,
      signal_type: item.institution ? "seed_funding" : "hiring_post",
      source_platform: item.institution ? "rss" : "manual",
      source_url: sourceUrl,
      title: `${companyName} — ${roleMentioned}`,
      raw_snippet: summary,
      role_mentioned: roleMentioned,
      relevance_score: 9,
      matched_proof_hook: proofHook,
      how_to_apply: item.how_to_apply || "",
      recent_paper: item.recent_paper || "",
      published_at: new Date().toISOString(),
    };
    outreach.signals.unshift(signal);
  } else {
    if (item.how_to_apply && !signal.how_to_apply) signal.how_to_apply = String(item.how_to_apply);
    if (item.recent_paper && !signal.recent_paper) signal.recent_paper = String(item.recent_paper);
  }

  const contactName = String(
    item.contact_name || (item.role ? item.name : item.institution ? item.name : `${companyName} Founder`)
  ).trim();
  const contactEmail = String(item.email || "").trim().toLowerCase() || null;
  let contact = outreach.contacts.find(
    (c) => c.company_id === company.id && c.name.toLowerCase() === contactName.toLowerCase()
  );
  if (!contact) {
    contact = {
      id: randomUUID(),
      company_id: company.id,
      signal_id: signal.id,
      name: contactName,
      role: item.role || (item.institution ? "PI / Lab Lead" : "Founder"),
      email: contactEmail,
      email_source: item.email_source || (contactEmail ? "manual" : "none"),
      confidence: item.confidence || (contactEmail ? "verified" : "missing"),
      status: "new",
      notes: item.how_to_apply ? `Apply: ${item.how_to_apply}` : "",
      emailed_at: null,
      followup_delay_days: 5,
      followup_due_at: null,
      followup_count: 0,
    };
    outreach.contacts.push(contact);
  } else {
    if (contactEmail && !contact.email) {
      contact.email = contactEmail;
      contact.email_source = item.email_source || "manual";
      contact.confidence = item.confidence || "verified";
    }
    if (!contact.signal_id) contact.signal_id = signal.id;
  }

  saveOutreachState(outreach);
  return { contact, signal, company, payload: buildOutreachPayload(outreach) };
}

export function sendItemToOutreachRadar(item, pythonBin = "python") {
  return ensureOutreachContactForDirectoryItem(item, pythonBin).payload;
}

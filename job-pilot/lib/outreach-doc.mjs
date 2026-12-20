/**
 * outreach-doc.mjs — Single-Document Unified Import & Export Engine.
 *
 * Allows importing OR exporting ALL:
 *   - Emails (with confidence & source)
 *   - Startup / Lab details (name, domain, website, batch/stage, locations, hiring status)
 *   - What it does (summary / one-liner / description)
 *   - Person's name & role (plus LinkedIn/X/source links & notes)
 * in a SINGLE document (.csv, .tsv, .json, .md, .txt, or printable .html).
 */

import { randomUUID } from "crypto";
import { loadOutreachState, saveOutreachState, buildOutreachPayload } from "./outreach-store.mjs";
import { loadDirectoriesState, saveDirectoriesState, getDirectoriesPayload } from "./directories-store.mjs";

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const URL_RE = /https?:\/\/[^\s<>"',)|]+/i;
const DEFAULT_HOOK = "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%";

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function cleanDomain(urlOrDomain = "", email = "") {
  const raw = String(urlOrDomain || "").trim().toLowerCase();
  if (raw) {
    const stripped = raw.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0].split("?")[0].trim();
    if (stripped.includes(".")) return stripped;
  }
  const em = String(email || "").trim().toLowerCase();
  if (em.includes("@")) {
    const d = em.split("@")[1];
    if (d && !/gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|proton\.me|icloud\.com/i.test(d)) {
      return d;
    }
  }
  return "";
}

function normalizeHeaderKey(h) {
  return String(h || "")
    .toLowerCase()
    .replace(/^\uFEFF/, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function pickField(obj, keys) {
  for (const k of keys) {
    const val = obj[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return "";
}

function normalizeRow(rawObj = {}) {
  const norm = {};
  for (const [k, v] of Object.entries(rawObj)) {
    if (v === undefined || v === null) continue;
    const nk = normalizeHeaderKey(k);
    if (!nk) continue;
    norm[nk] = Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v).trim();
  }

  let email = pickField(norm, [
    "email", "email_address", "founder_email", "contact_email", "person_email", "public_email", "mail", "e_mail", "inbox",
  ]).toLowerCase();
  const emMatch = email.match(EMAIL_RE);
  email = emMatch ? emMatch[0].toLowerCase() : "";

  const startupName = pickField(norm, [
    "startup_name", "company_name", "company", "startup", "organization", "org", "institution", "university", "lab", "name_of_startup",
  ]);
  let personName = pickField(norm, [
    "person_name", "contact_name", "founder_name", "founder", "person", "full_name", "recipient", "owner", "pi", "professor", "researcher",
  ]);
  // If only "name" column exists, disambiguate using company/email presence
  if (!personName && norm.name) {
    if (startupName || email) {
      personName = norm.name;
    }
  }
  const finalStartup = startupName || (!personName && norm.name ? norm.name : "") || (email ? cleanDomain("", email).split(".")[0] : "");
  const finalPerson = personName || (finalStartup ? `${finalStartup} Founder` : "");

  if (!finalStartup && !email && !personName) return null;

  const website = pickField(norm, ["website", "company_url", "site", "url", "website_or_url", "company_website", "link", "lab_url"]);
  const domain = cleanDomain(pickField(norm, ["domain", "company_domain"]) || website, email);
  const whatItDoes = pickField(norm, [
    "what_it_does", "what_they_do", "what_they_build", "what_it_builds", "startup_summary", "company_summary",
    "one_liner", "one_line_summary", "summary", "description", "startup_details", "details", "about", "notes_or_apply", "topic",
  ]);
  const role = pickField(norm, ["person_role", "contact_role", "role", "title", "role_or_topic", "position", "designation"]) || "Founder";
  const batch = pickField(norm, ["batch", "stage", "round", "batch_or_stage", "batch_or_country", "funding", "funding_stage"]);
  const locations = pickField(norm, ["locations", "location", "city", "country", "hq", "region"]);
  const hiringRaw = pickField(norm, ["is_hiring", "hiring", "hiring_status"]);
  const isHiring = /^(true|yes|1|y|hiring)$/i.test(hiringRaw);
  const linkedinUrl = pickField(norm, ["linkedin_url", "linkedin", "linkedin_profile"]);
  const twitterUrl = pickField(norm, ["twitter_url", "twitter", "x_url", "x"]);
  const ycUrl = pickField(norm, ["yc_url", "yc_link"]);
  const sourceUrl = pickField(norm, ["source_url", "post_url", "article_url", "paper_url"]) || ycUrl || website;
  const notes = pickField(norm, ["notes", "how_to_apply", "apply", "instructions", "recent_paper", "raw_snippet"]);
  const hook = pickField(norm, ["matched_proof_hook", "proof_hook", "hook"]) || DEFAULT_HOOK;
  const confRaw = pickField(norm, ["confidence", "email_confidence"]).toLowerCase();
  const confidence = email
    ? (["verified", "scraped", "likely", "guessed"].includes(confRaw) ? confRaw : "verified")
    : "missing";
  const sourceType = pickField(norm, ["source_type", "type"]).toLowerCase() || "imported";
  const roleMentioned = pickField(norm, ["role_mentioned", "target_role", "open_role"]) || "AI / ML Engineer";

  return {
    person_name: finalPerson,
    person_role: role,
    email,
    confidence,
    email_source: email ? (pickField(norm, ["email_source"]) || "imported") : "none",
    startup_name: finalStartup ? finalStartup.charAt(0).toUpperCase() + finalStartup.slice(1) : "Startup",
    domain,
    website: website || (domain ? `https://${domain}` : ""),
    yc_url: ycUrl,
    batch_or_stage: batch,
    locations,
    is_hiring: isHiring,
    what_it_does: whatItDoes,
    role_mentioned: roleMentioned,
    linkedin_url: linkedinUrl,
    twitter_url: twitterUrl,
    source_url: sourceUrl,
    notes,
    matched_proof_hook: hook,
    source_type: sourceType,
  };
}

function splitDelimitedLine(line, delim) {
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
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseDelimitedText(text, delim = ",") {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitDelimitedLine(lines[0], delim).map(normalizeHeaderKey);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], delim);
    if (cols.every((c) => !c)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cols[idx] ?? "";
    });
    const norm = normalizeRow(obj);
    if (norm) rows.push(norm);
  }
  return rows;
}

function parseMarkdownTable(text) {
  const tableLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && l.includes("|", 1));
  if (tableLines.length < 3) return [];

  const toCells = (line) =>
    line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

  const headers = toCells(tableLines[0]).map(normalizeHeaderKey);
  const rows = [];
  for (let i = 1; i < tableLines.length; i++) {
    const cells = toCells(tableLines[i]);
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // separator row
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cells[idx] ?? "";
    });
    const norm = normalizeRow(obj);
    if (norm) rows.push(norm);
  }
  return rows;
}

function parseJsonDocument(text) {
  const parsed = JSON.parse(text);
  let rawList = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === "object") {
    // Support our own exported bundle JSON format OR generic wrapper objects
    for (const key of ["records", "items", "rows", "contacts", "founder_contacts", "founders", "startups", "leads", "companies", "ai_startups", "researchers"]) {
      if (Array.isArray(parsed[key])) {
        rawList = rawList.concat(parsed[key]);
      }
    }
    if (!rawList.length && (parsed.email || parsed.startup_name || parsed.company_name || parsed.company)) {
      rawList = [parsed];
    }
  }
  return rawList.map((r) => normalizeRow(r)).filter(Boolean);
}

function parseFreeformTextBlocks(text) {
  // Splits on markdown horizontal rules, headings, or blank lines
  const blocks = text
    .split(/(?:\r?\n\s*(?:---+|\*\*\*+)\s*\r?\n|\r?\n(?=#{1,4}\s)|\r?\n\s*\r?\n+)/)
    .map((b) => b.trim())
    .filter(Boolean);

  const rows = [];
  for (const block of blocks) {
    const obj = {};
    const extraLines = [];
    const lines = block.split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);

    for (const line of lines) {
      const heading = line.match(/^#{1,4}\s+(.+)$/);
      if (heading) {
        if (!obj.startup_name) obj.startup_name = heading[1].replace(/\*\*/g, "").trim();
        continue;
      }

      const kv = line.match(/^\*{0,2}([a-zA-Z][a-zA-Z0-9\s/_-]{1,28})\*{0,2}\s*[:=]\s*(.+)$/);
      if (kv) {
        const key = normalizeHeaderKey(kv[1]);
        const val = kv[2].replace(/\*\*/g, "").trim();
        if (/(email|mail|inbox)/.test(key)) obj.email = val;
        else if (/(company|startup|org|institution|university|lab)/.test(key)) obj.startup_name = val;
        else if (/(person|founder|contact|name|recipient|pi|professor)/.test(key)) obj.person_name = val;
        else if (/(role|title|position)/.test(key)) obj.person_role = val;
        else if (/(what|about|summary|desc|detail|build|focus|topic)/.test(key)) obj.what_it_does = val;
        else if (/(web|site|url|domain|link)/.test(key)) obj.website = val;
        else if (/(batch|stage|round|funding)/.test(key)) obj.batch_or_stage = val;
        else if (/(location|city|country|hq)/.test(key)) obj.locations = val;
        else if (/(hiring)/.test(key)) obj.is_hiring = val;
        else if (/(linkedin)/.test(key)) obj.linkedin_url = val;
        else if (/(twitter|^x$)/.test(key)) obj.twitter_url = val;
        else if (/(note|apply|hook)/.test(key)) obj.notes = val;
        else extraLines.push(line);
        continue;
      }

      // Line with inline email fallback
      const em = line.match(EMAIL_RE);
      if (em && !obj.email) {
        obj.email = em[0];
        const withoutEmail = line.replace(em[0], "").replace(/[<>()|,;]+/g, " ").trim();
        if (withoutEmail && !obj.person_name) obj.person_name = withoutEmail.split("—")[0].split("-")[0].trim();
        continue;
      }

      const url = line.match(URL_RE);
      if (url && !obj.website) {
        obj.website = url[0];
      }
      extraLines.push(line);
    }

    if (!obj.what_it_does && extraLines.length) {
      obj.what_it_does = extraLines.join(" ").slice(0, 400);
    }
    const norm = normalizeRow(obj);
    if (norm && (norm.email || norm.what_it_does || (norm.startup_name && norm.startup_name !== "Startup"))) {
      rows.push(norm);
    }
  }
  return rows;
}

export function parseOutreachDocument(text, filename = "") {
  const raw = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!raw) throw new Error("Document content is empty.");
  const ext = String(filename || "").toLowerCase().split(".").pop();

  let formatDetected = "text";
  let rows = [];

  if (ext === "json" || raw.startsWith("{") || raw.startsWith("[")) {
    try {
      rows = parseJsonDocument(raw);
      formatDetected = "json";
    } catch {
      // fall through to other formats
    }
  }

  if (!rows.length && raw.split(/\r?\n/).some((l) => /^\s*\|.+\|.+\|/.test(l))) {
    const mdRows = parseMarkdownTable(raw);
    if (mdRows.length) {
      rows = mdRows;
      formatDetected = "markdown_table";
    }
  }

  if (!rows.length && (ext === "tsv" || (raw.split(/\r?\n/)[0] || "").includes("\t"))) {
    const tsvRows = parseDelimitedText(raw, "\t");
    if (tsvRows.length) {
      rows = tsvRows;
      formatDetected = "tsv";
    }
  }

  if (!rows.length && (ext === "csv" || (raw.split(/\r?\n/)[0] || "").includes(","))) {
    const firstHeader = (raw.split(/\r?\n/)[0] || "").toLowerCase();
    if (/(email|company|startup|founder|person|name|what|summary|description|website|domain|org)/.test(firstHeader)) {
      const csvRows = parseDelimitedText(raw, ",");
      if (csvRows.length) {
        rows = csvRows;
        formatDetected = "csv";
      }
    }
  }

  if (!rows.length) {
    rows = parseFreeformTextBlocks(raw);
    formatDetected = ext === "md" ? "markdown_notes" : "text_blocks";
  }

  if (!rows.length) {
    throw new Error("Could not detect structured rows. Try CSV/TSV with headers (startup, person, email, what_it_does), JSON array, Markdown table, or key-value blocks (Company: / Name: / Email: / What it does:).");
  }

  const withEmail = rows.filter((r) => Boolean(r.email)).length;
  const withSummary = rows.filter((r) => Boolean(r.what_it_does)).length;
  const uniqueStartups = new Set(rows.map((r) => slugify(r.startup_name || r.domain)).filter(Boolean)).size;

  return {
    formatDetected,
    rows,
    stats: {
      totalRows: rows.length,
      withEmail,
      withSummary,
      uniqueStartups,
    },
  };
}

export function importOutreachDocument({
  text,
  filename = "",
  addToQueue = true,
  addToDirectories = true,
  pythonBin = "python",
} = {}) {
  const parsed = parseOutreachDocument(text, filename);
  const nowIso = new Date().toISOString();

  let importedQueue = 0;
  let importedFounders = 0;
  let importedStartups = 0;
  let skipped = 0;

  let outreachPayload = null;
  let directoriesPayload = null;

  if (addToQueue) {
    const outreach = loadOutreachState(pythonBin);
    for (const r of parsed.rows) {
      const compName = r.startup_name || "Startup";
      const domain = r.domain || null;
      const summary = r.what_it_does || `${compName} — imported from document`;

      let company = outreach.companies.find(
        (c) => (domain && (c.domain || "").toLowerCase() === domain) || c.name.toLowerCase() === compName.toLowerCase()
      );
      if (!company) {
        company = {
          id: randomUUID(),
          name: compName,
          domain,
          one_line_summary: summary,
          known_email_pattern: null,
        };
        outreach.companies.push(company);
      } else {
        if (domain && !company.domain) company.domain = domain;
        if (r.what_it_does && (!company.one_line_summary || company.one_line_summary.includes("imported"))) {
          company.one_line_summary = r.what_it_does;
        }
      }

      const sourceUrl = r.source_url || r.website || `https://doc-import.local/${slugify(compName)}`;
      let signal = outreach.signals.find((s) => s.company_id === company.id && s.source_url === sourceUrl);
      if (!signal) {
        signal = {
          id: randomUUID(),
          company_id: company.id,
          signal_type: /seed|funding|pre-seed|series/i.test(r.batch_or_stage) ? "seed_funding" : "hiring_post",
          source_platform: "manual",
          source_url: sourceUrl,
          title: `${compName} — ${r.role_mentioned}`,
          raw_snippet: summary,
          role_mentioned: r.role_mentioned,
          relevance_score: r.email ? 9 : 8,
          matched_proof_hook: r.matched_proof_hook || DEFAULT_HOOK,
          published_at: nowIso,
        };
        outreach.signals.unshift(signal);
      } else if (r.what_it_does) {
        signal.raw_snippet = r.what_it_does;
      }

      const personName = r.person_name || `${compName} Founder`;
      const existingCt = outreach.contacts.find(
        (c) =>
          (r.email && c.email && c.email.toLowerCase() === r.email) ||
          (c.company_id === company.id && c.name.toLowerCase() === personName.toLowerCase())
      );

      if (!existingCt) {
        outreach.contacts.push({
          id: randomUUID(),
          company_id: company.id,
          signal_id: signal.id,
          name: personName,
          role: r.person_role || "Founder",
          email: r.email || null,
          email_source: r.email ? r.email_source : "none",
          confidence: r.email ? r.confidence : "missing",
          status: "new",
          notes: r.notes || "",
          emailed_at: null,
          followup_delay_days: 5,
          followup_due_at: null,
          followup_count: 0,
        });
        importedQueue++;
      } else {
        let updated = false;
        if (r.email && !existingCt.email) {
          existingCt.email = r.email;
          existingCt.email_source = r.email_source;
          existingCt.confidence = r.confidence;
          updated = true;
        }
        if (r.notes && !existingCt.notes) {
          existingCt.notes = r.notes;
          updated = true;
        }
        if (updated) importedQueue++;
        else skipped++;
      }
    }
    saveOutreachState(outreach);
    outreachPayload = buildOutreachPayload(outreach);
  }

  if (addToDirectories) {
    const dirs = loadDirectoriesState();
    const startupBySlug = new Map(dirs.ai_startups.map((s) => [s.slug || slugify(s.name), s]));
    const founderByKey = new Map(
      dirs.founder_contacts.map((c) => [c.email ? `em:${c.email.toLowerCase()}` : `cn:${slugify(c.company_name)}:${slugify(c.name)}`, c])
    );

    for (const r of parsed.rows) {
      const slug = slugify(r.startup_name || r.domain || "startup");
      if (!slug) continue;

      const existingSt = startupBySlug.get(slug);
      startupBySlug.set(slug, {
        ...(existingSt || {}),
        id: existingSt?.id || `doc-${slug}`,
        name: r.startup_name || existingSt?.name || "Startup",
        slug,
        batch: r.batch_or_stage || existingSt?.batch || "Imported Doc",
        website: r.website || existingSt?.website || "",
        domain: r.domain || existingSt?.domain || "",
        one_liner: r.what_it_does || existingSt?.one_liner || "",
        long_description: existingSt?.long_description || r.what_it_does || "",
        team_size: existingSt?.team_size || 0,
        is_hiring: r.is_hiring || existingSt?.is_hiring || false,
        locations: r.locations || existingSt?.locations || "",
        industry: existingSt?.industry || "AI",
        subindustry: existingSt?.subindustry || "",
        tags: existingSt?.tags || ["Imported Doc"],
        yc_url: r.yc_url || existingSt?.yc_url || "",
        logo_url: existingSt?.logo_url || "",
        matched_proof_hook: r.matched_proof_hook || existingSt?.matched_proof_hook || DEFAULT_HOOK,
      });
      if (!existingSt) importedStartups++;

      const key = r.email ? `em:${r.email.toLowerCase()}` : `cn:${slug}:${slugify(r.person_name)}`;
      const existingFc = founderByKey.get(key);
      if (r.email || (r.person_name && !/founder$/i.test(r.person_name))) {
        founderByKey.set(key, {
          ...(existingFc || {}),
          id: existingFc?.id || `doc-fc-${slug}-${slugify(r.person_name || r.email)}`,
          company_name: r.startup_name || existingFc?.company_name || "Startup",
          company_slug: slug,
          company_domain: r.domain || existingFc?.company_domain || "",
          website: r.website || existingFc?.website || "",
          yc_url: r.yc_url || existingFc?.yc_url || "",
          batch: r.batch_or_stage || existingFc?.batch || "Imported Doc",
          one_liner: r.what_it_does || existingFc?.one_liner || "",
          is_hiring: r.is_hiring || existingFc?.is_hiring || false,
          name: r.person_name || existingFc?.name || `${r.startup_name} Founder`,
          role: r.person_role || existingFc?.role || "Founder",
          email: r.email || existingFc?.email || "",
          email_source: r.email ? r.email_source : (existingFc?.email_source || "none"),
          confidence: r.email ? r.confidence : (existingFc?.confidence || "missing"),
          linkedin_url: r.linkedin_url || existingFc?.linkedin_url || "",
          twitter_url: r.twitter_url || existingFc?.twitter_url || "",
          matched_proof_hook: r.matched_proof_hook || existingFc?.matched_proof_hook || DEFAULT_HOOK,
          updated_at: nowIso,
        });
        if (!existingFc) importedFounders++;
      }
    }

    dirs.ai_startups = Array.from(startupBySlug.values());
    dirs.founder_contacts = Array.from(founderByKey.values());
    dirs.last_synced = { ...(dirs.last_synced || {}), founder_contacts: nowIso, ai_startups: nowIso };
    saveDirectoriesState(dirs);
    directoriesPayload = getDirectoriesPayload(dirs);
  }

  return {
    formatDetected: parsed.formatDetected,
    stats: parsed.stats,
    importedQueue,
    importedFounders,
    importedStartups,
    skipped,
    outreachPayload,
    directoriesPayload,
  };
}

export function collectUnifiedOutreachRecords({ onlyWithEmail = false, pythonBin = "python" } = {}) {
  const outreach = loadOutreachState(pythonBin);
  const dirs = loadDirectoriesState();

  const companyById = new Map((outreach.companies || []).map((c) => [c.id, c]));
  const signalById = new Map((outreach.signals || []).map((s) => [s.id, s]));

  // Map startup descriptions from YC S26 + AI Startups for enriching founder rows
  const startupInfo = new Map();
  for (const s of [...(dirs.yc_s26 || []), ...(dirs.ai_startups || [])]) {
    const key = slugify(s.slug || s.name);
    if (!key) continue;
    if (!startupInfo.has(key)) startupInfo.set(key, s);
    else {
      const prev = startupInfo.get(key);
      if (!prev.one_liner && s.one_liner) startupInfo.set(key, { ...prev, ...s });
    }
  }

  const seen = new Set();
  const records = [];
  const addRec = (rec) => {
    const emKey = rec.email ? `em:${rec.email.toLowerCase()}` : "";
    const altKey = `sp:${slugify(rec.startup_name)}:${slugify(rec.person_name || "")}`;
    if ((emKey && seen.has(emKey)) || seen.has(altKey)) return;
    if (onlyWithEmail && !rec.email) return;
    if (emKey) seen.add(emKey);
    seen.add(altKey);
    records.push(rec);
  };

  // 1. Daily Queue / Outreach Radar contacts (includes manually drafted & emailed leads)
  for (const ct of outreach.contacts || []) {
    const comp = companyById.get(ct.company_id) || {};
    const sig = signalById.get(ct.signal_id) || {};
    const stInfo = startupInfo.get(slugify(comp.name || "")) || {};
    addRec({
      source_type: sig.signal_type || "radar_lead",
      startup_name: comp.name || "Startup",
      domain: comp.domain || stInfo.domain || "",
      website: stInfo.website || (comp.domain ? `https://${comp.domain}` : ""),
      batch_or_stage: stInfo.batch || (sig.signal_type === "seed_funding" ? "Seed Funding" : "Hiring Post"),
      locations: stInfo.locations || "",
      is_hiring: Boolean(stInfo.is_hiring || sig.signal_type === "hiring_post"),
      what_it_does: comp.one_line_summary || stInfo.one_liner || sig.raw_snippet || sig.title || "",
      person_name: ct.name || "",
      person_role: ct.role || "Founder",
      email: (ct.email || "").toLowerCase(),
      confidence: ct.confidence || "missing",
      email_source: ct.email_source || "none",
      status: ct.status || "new",
      followup_due_at: ct.followup_due_at || "",
      linkedin_url: "",
      twitter_url: "",
      source_url: sig.source_url || stInfo.yc_url || "",
      notes: ct.notes || sig.how_to_apply || "",
    });
  }

  // 2. Founder contacts from YC S26 + AI Founders + CSV imports
  for (const fc of dirs.founder_contacts || []) {
    const stInfo = startupInfo.get(slugify(fc.company_slug || fc.company_name)) || {};
    const what = fc.one_liner || stInfo.one_liner || stInfo.long_description || "";
    addRec({
      source_type: (fc.batch || "").toLowerCase() === "summer 2026" ? "yc_s26_founder" : "founder_contact",
      startup_name: fc.company_name || stInfo.name || "Startup",
      domain: fc.company_domain || stInfo.domain || "",
      website: fc.website || stInfo.website || "",
      batch_or_stage: fc.batch || stInfo.batch || "",
      locations: stInfo.locations || "",
      is_hiring: Boolean(fc.is_hiring || stInfo.is_hiring),
      what_it_does: what.slice(0, 400),
      person_name: fc.name || "",
      person_role: fc.role || "Founder",
      email: (fc.email || "").toLowerCase(),
      confidence: fc.confidence || "missing",
      email_source: fc.email_source || "none",
      status: "new",
      followup_due_at: "",
      linkedin_url: fc.linkedin_url || "",
      twitter_url: fc.twitter_url || "",
      source_url: fc.yc_url || stInfo.yc_url || fc.website || "",
      notes: "",
    });
  }

  // 3. AI Research Labs (OpenAlex PIs abroad)
  for (const r of dirs.researchers || []) {
    addRec({
      source_type: "research_lab",
      startup_name: r.institution || "Research Lab",
      domain: "",
      website: r.lab_url || r.paper_url || "",
      batch_or_stage: r.country || "Global",
      locations: r.country || "",
      is_hiring: false,
      what_it_does: `${r.topic || "AI Research"}${r.recent_paper ? ` — Paper (${r.paper_year || 2026}): ${r.recent_paper}` : ""}`,
      person_name: r.name || "",
      person_role: "PI / Researcher",
      email: (r.email || "").toLowerCase(),
      confidence: r.confidence || "missing",
      email_source: r.email_source || "none",
      status: "new",
      followup_due_at: "",
      linkedin_url: "",
      twitter_url: "",
      source_url: r.paper_url || r.lab_url || "",
      notes: r.how_to_apply || "",
    });
  }

  // 4. All remaining startups (when not filtering to onlyWithEmail)
  if (!onlyWithEmail) {
    for (const s of [...(dirs.yc_s26 || []), ...(dirs.ai_startups || [])]) {
      addRec({
        source_type: (s.batch || "").toLowerCase() === "summer 2026" ? "yc_s26_startup" : "ai_startup",
        startup_name: s.name || "Startup",
        domain: s.domain || "",
        website: s.website || "",
        batch_or_stage: s.batch || "",
        locations: s.locations || "",
        is_hiring: Boolean(s.is_hiring),
        what_it_does: (s.one_liner || s.long_description || "").slice(0, 400),
        person_name: "",
        person_role: "",
        email: "",
        confidence: "missing",
        email_source: "none",
        status: "",
        followup_due_at: "",
        linkedin_url: "",
        twitter_url: "",
        source_url: s.yc_url || s.website || "",
        notes: "",
      });
    }
  }

  return records;
}

function csvCell(val) {
  let s = String(val ?? "").replace(/\r?\n/g, " ").trim();
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportUnifiedOutreachDocument({ format = "csv", onlyWithEmail = false, pythonBin = "python" } = {}) {
  const fmt = String(format || "csv").toLowerCase();
  const records = collectUnifiedOutreachRecords({ onlyWithEmail, pythonBin });
  const suffix = onlyWithEmail ? "_emails_only" : "_complete";

  if (fmt === "json") {
    return {
      filename: `job_pilot_outreach${suffix}.json`,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          total_records: records.length,
          with_email: records.filter((r) => Boolean(r.email)).length,
          records,
        },
        null,
        2
      ),
    };
  }

  if (fmt === "md" || fmt === "markdown") {
    const withEmail = records.filter((r) => r.email).length;
    const lines = [
      `# Job Pilot — Unified Outreach Document`,
      ``,
      `- **Exported:** ${new Date().toISOString().slice(0, 10)}`,
      `- **Total Entries:** ${records.length.toLocaleString()} (${withEmail.toLocaleString()} with email)`,
      ``,
      `| Startup / Lab | Person | Role | Email | Confidence | What It Does | Batch / Stage | Website / Source |`,
      `| --- | --- | --- | --- | --- | --- | --- | --- |`,
      ...records.map((r) => {
        const clean = (s) => String(s || "").replace(/\|/g, "/").replace(/\r?\n/g, " ").trim();
        return `| ${clean(r.startup_name)} | ${clean(r.person_name)} | ${clean(r.person_role)} | ${clean(r.email)} | ${clean(r.confidence)} | ${clean(r.what_it_does).slice(0, 180)} | ${clean(r.batch_or_stage)} | ${clean(r.website || r.source_url)} |`;
      }),
    ];
    return {
      filename: `job_pilot_outreach${suffix}.md`,
      contentType: "text/markdown; charset=utf-8",
      body: lines.join("\n"),
    };
  }

  if (fmt === "html" || fmt === "doc" || fmt === "pdf") {
    const withEmail = records.filter((r) => r.email).length;
    const rowsHtml = records
      .map(
        (r) => `<tr>
          <td><strong>${escapeHtml(r.startup_name)}</strong>${r.domain ? `<br><small>${escapeHtml(r.domain)}</small>` : ""}${r.is_hiring ? ` <span class="badge">Hiring</span>` : ""}</td>
          <td>${escapeHtml(r.person_name)}${r.person_role ? `<br><small>${escapeHtml(r.person_role)}</small>` : ""}</td>
          <td>${r.email ? `<a href="mailto:${escapeHtml(r.email)}">${escapeHtml(r.email)}</a><br><small>${escapeHtml(r.confidence)}</small>` : "—"}</td>
          <td>${escapeHtml(r.what_it_does)}</td>
          <td>${escapeHtml(r.batch_or_stage)}${r.locations ? `<br><small>${escapeHtml(r.locations)}</small>` : ""}</td>
          <td>${r.website ? `<a href="${escapeHtml(r.website)}">Website</a>` : ""}${r.source_url && r.source_url !== r.website ? `<br><a href="${escapeHtml(r.source_url)}">Source</a>` : ""}</td>
        </tr>`
      )
      .join("\n");

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Job Pilot — Unified Outreach Document</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 24px; color: #0f172a; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .meta { color: #475569; margin-bottom: 16px; font-size: 13px; }
  .print-btn { padding: 8px 14px; background: #2563eb; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; }
  small { color: #64748b; }
  .badge { display: inline-block; background: #dcfce7; color: #166534; font-size: 10px; padding: 1px 5px; border-radius: 99px; font-weight: 700; }
  @media print { .print-btn { display: none; } body { margin: 10px; } }
</style>
</head>
<body>
  <h1>Job Pilot — Unified Outreach Document</h1>
  <div class="meta">Exported ${new Date().toISOString().slice(0, 10)} · ${records.length.toLocaleString()} entries (${withEmail.toLocaleString()} with email)</div>
  <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  <table>
    <thead>
      <tr><th>Startup / Lab</th><th>Person</th><th>Email</th><th>What It Does</th><th>Stage / Location</th><th>Links</th></tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
    return {
      filename: `job_pilot_outreach${suffix}.html`,
      contentType: "text/html; charset=utf-8",
      body: html,
    };
  }

  // Default: single master CSV
  const headers = [
    "startup_name",
    "person_name",
    "person_role",
    "email",
    "confidence",
    "email_source",
    "what_it_does",
    "domain",
    "website",
    "batch_or_stage",
    "locations",
    "is_hiring",
    "source_type",
    "status",
    "followup_due_at",
    "linkedin_url",
    "twitter_url",
    "source_url",
    "notes",
  ];
  const lines = [
    headers.map(csvCell).join(","),
    ...records.map((r) => headers.map((h) => csvCell(r[h])).join(",")),
  ];
  return {
    filename: `job_pilot_outreach${suffix}.csv`,
    contentType: "text/csv; charset=utf-8",
    body: lines.join("\n"),
  };
}

/**
 * DeepSeek API helper — evaluates jobs and generates application answers.
 */

const API_URL = "https://api.deepseek.com/v1/chat/completions";
const MODEL = "deepseek-chat";

function getDeepSeekKey() {
  return (process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || "").trim();
}

export function hasDeepSeekKey() {
  return Boolean(getDeepSeekKey());
}

async function callDeepSeek(messages, temperature = 0.4, maxTokens = 2048) {
  const apiKey = getDeepSeekKey();
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is not configured.");
  }
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model: MODEL, messages, temperature, max_tokens: maxTokens }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`DeepSeek API ${res.status}: ${err}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

/**
 * Evaluate a job description against the candidate's CV.
 * Returns { score, verdict, summary, strengths, gaps }
 */
export async function evaluateJob(jobTitle, company, description, cvText) {
  const prompt = `You are a career advisor. Evaluate how well this candidate matches the job.

## Candidate CV
${cvText}

## Job
**Title:** ${jobTitle}
**Company:** ${company}
**Description:**
${description}

## Instructions
Rate the match from 1.0 to 5.0 (one decimal). Return ONLY valid JSON:
{
  "score": 4.2,
  "verdict": "APPLY" or "SKIP" or "STRETCH",
  "summary": "2-3 sentence match summary",
  "strengths": ["strength1", "strength2", "strength3"],
  "gaps": ["gap1", "gap2"]
}`;

  const raw = await callDeepSeek([{ role: "user", content: prompt }]);
  try {
    // Extract JSON from possible markdown code block
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr);
  } catch {
    return { score: 0, verdict: "ERROR", summary: raw, strengths: [], gaps: [] };
  }
}

/**
 * Generate application answers — cover letter + screening question answers.
 */
export async function generateAnswers(jobTitle, company, description, cvText) {
  const prompt = `You are a career coach helping a candidate apply for a job. Generate tailored application materials.

## Candidate CV
${cvText}

## Job
**Title:** ${jobTitle}
**Company:** ${company}
**Description:**
${description}

## Instructions
Generate application materials. Return ONLY valid JSON:
{
  "coverLetter": "A concise, compelling 3-paragraph cover letter tailored to this specific role. Be specific about matching skills.",
  "whyInterested": "2-3 sentences for 'Why are you interested in this role?'",
  "whyHireMe": "2-3 sentences for 'Why should we hire you?'",
  "relevantExperience": "2-3 sentences highlighting most relevant experience",
  "salaryExpectation": "A diplomatic answer about salary expectations for the Indian market",
  "availability": "Available to start immediately / within 2 weeks"
}`;

  const raw = await callDeepSeek([{ role: "user", content: prompt }], 0.5);
  try {
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr);
  } catch {
    return { coverLetter: raw, whyInterested: "", whyHireMe: "", relevantExperience: "", salaryExpectation: "", availability: "" };
  }
}

/**
 * Generate technical interview prep cheat sheet tailored to the job and candidate.
 */
export async function generateInterviewPrep(jobTitle, company, description, cvText) {
  const prompt = `You are a Principal AI & Computer Vision Staff Engineer interviewing this candidate for this exact job.
Generate an actionable, high-yield technical interview preparation cheat sheet.

## Candidate CV
${cvText}

## Target Job
**Title:** ${jobTitle}
**Company:** ${company}
**Description:**
${description}

## Instructions
Generate tailored technical interview prep. Return ONLY valid JSON:
{
  "summary": "1-2 sentence core technical focus of this interview (e.g. edge inference latency vs accuracy, TensorRT optimization, YOLO architectures)",
  "technicalQuestions": [
    {
      "question": "Deep technical question #1 they are likely to ask based on this JD",
      "whyTheyAsk": "What the interviewer is evaluating",
      "suggestedAnswer": "How to answer with confidence, referencing specific facts from the candidate's CV (e.g. Mayonix INT8/FP16 quantization, sub-100ms latency, YOLOv8/v9 92%+ mAP, IEEE papers, AlphaSense)"
    },
    {
      "question": "Deep technical question #2 based on their tech stack",
      "whyTheyAsk": "What the interviewer is evaluating",
      "suggestedAnswer": "Detailed answer connecting CV skills to their problem"
    },
    {
      "question": "Deep technical question #3 based on their tech stack",
      "whyTheyAsk": "What the interviewer is evaluating",
      "suggestedAnswer": "Detailed answer connecting CV skills to their problem"
    }
  ],
  "systemDesignScenario": {
    "scenario": "A real-world edge/cloud ML design problem relevant to this company",
    "approach": "Key architecture steps: data pipeline, model quantization (INT8/FP16), TensorRT/TFLite/ONNX acceleration, FastAPI/Docker serving, real-world monitoring"
  },
  "questionsForInterviewer": [
    "High-impact question #1 to ask the interviewer to demonstrate technical depth",
    "High-impact question #2 about their deployment constraints and edge hardware",
    "High-impact question #3 about their model iteration and production feedback loops"
  ]
}`;

  const raw = await callDeepSeek([{ role: "user", content: prompt }], 0.4);
  try {
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr);
  } catch {
    return {
      summary: "Interview prep generated",
      technicalQuestions: [],
      systemDesignScenario: { scenario: "", approach: "" },
      questionsForInterviewer: []
    };
  }
}

/**
 * Generate cold outreach messages (LinkedIn connection note, InMail, and Cold Email).
 */
export async function generateColdOutreach(jobTitle, company, description, cvText) {
  const prompt = `You are an executive tech recruiter and founder advisor. Write ultra-high-converting cold outreach messages for this candidate to send directly to founders, engineering directors, or tech recruiters at this company.

Rules:
- Be punchy, direct, and zero-fluff. Never use generic corporate openers like 'I hope this email finds you well'.
- Lead with high-impact proof of work and concrete metrics from candidate's CV (e.g., 92%+ mAP with YOLOv8/v9, sub-100ms mobile TensorRT/TFLite quantization, published IEEE papers).
- Include clear call to action.

## Candidate CV
${cvText}

## Target Job
**Title:** ${jobTitle}
**Company:** ${company}
**Description:**
${description}

## Instructions
Generate cold outreach templates. Return ONLY valid JSON:
{
  "linkedinNote": "Punchy LinkedIn connection request note under 280 characters with hook and metrics.",
  "linkedinInMail": "Concise 3-paragraph direct message for LinkedIn InMail or Twitter/X DM.",
  "emailSubject": "Compelling, high-open-rate email subject line (e.g. 'CV/Edge AI Engineer — 92% mAP / sub-100ms inference')",
  "emailBody": "3-paragraph cold email tailored specifically to this role and company.",
  "followUp": "1-sentence polite check-in message to send 5 days later if no reply."
}`;

  const raw = await callDeepSeek([{ role: "user", content: prompt }], 0.5);
  try {
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr);
  } catch {
    return {
      linkedinNote: "",
      linkedinInMail: raw,
      emailSubject: `Application for ${jobTitle}`,
      emailBody: raw,
      followUp: ""
    };
  }
}

/**
 * Answer custom or portal questions for an application form.
 * Accepts either an array of questions or a multi-line string of questions.
 */
export async function answerFormQuestions(questionsInput, jobTitle, company, description, cvText) {
  let questions = [];
  if (Array.isArray(questionsInput)) {
    questions = questionsInput.map((q) => (typeof q === "string" ? q.trim() : q.question || "")).filter(Boolean);
  } else if (typeof questionsInput === "string") {
    questions = questionsInput
      .split(/\n+/)
      .map((q) => q.replace(/^\s*[-*•\d+.)]\s*/, "").trim())
      .filter((q) => q.length > 3);
  }

  if (questions.length === 0) {
    questions = [
      "Why are you interested in this role?",
      "Why should we hire you over other candidates?",
      "Describe your hands-on experience with the core skills required for this job.",
      "What is your current notice period and availability?"
    ];
  }

  const prompt = `You are an elite career agent representing candidate Prakhar Pragyan Chaubey.
Candidate Profile & Track Record:
- Name: Prakhar Pragyan Chaubey
- Education: B.Tech Computer Science (Expected 2026, ABES EC)
- Current Role: Machine Learning Engineer at Mayonix Innovation (February 2026 – Present)
- Real Core Metrics:
  * 92%+ mAP with YOLOv8 & YOLOv9 architectures on real-world mobile camera inputs
  * Sub-100ms end-to-end edge inference on iOS/Android via INT8/FP16 quantization, structured pruning & TensorRT / TFLite
  * U-Net semantic segmentation, MobileNetV3-Small, OpenCV/NumPy preprocessing
- Notable Project: AlphaSense AI (multi-branch DL trading system with PyTorch, Temporal Fusion Transformer, Bidirectional Mamba, Stable-Baselines3 DRL)
- Publications: IEEE WAMS 2025 (Chennai) & INCSTIC-2025 accepted papers on ML-aided design and Image Fusion
- Location: Ghaziabad, Uttar Pradesh, India (Authorized in India; open to remote worldwide or hybrid)
- Notice Period: Immediately available (or within 15-30 days)
- Compensation: ₹12L-₹24L INR / $50K-$80K USD (flexible and competitive)

Target Role: ${jobTitle}
Company: ${company}
Job Description:
${description}

The employer's application form asks the following question(s):
${JSON.stringify(questions, null, 2)}

Instructions:
1. Provide a tailored, persuasive, and 100% truthful answer to EACH question.
2. Formulate answers using the candidate's exact real projects (Mayonix, AlphaSense, IEEE papers, YOLOv8/v9, PyTorch, TensorRT).
3. Do NOT hallucinate past companies, unearned degrees, or metrics.
4. Keep answers concise, natural, confident, and direct (2-4 sentences or structured bullets if asking for steps).
5. Output ONLY a valid JSON array of objects with keys "question" and "answer":
[
  {
    "question": "...",
    "answer": "..."
  }
]`;

  const raw = await callDeepSeek([{ role: "user", content: prompt }], 0.3);
  try {
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    return JSON.parse(jsonStr);
  } catch {
    return questions.map((q) => ({ question: q, answer: raw }));
  }
}

/**
 * Draft a concise, human, company-tailored cold outreach email OR a 4-5 day follow-up check-in
 * using the inbuilt DeepSeek API, strictly grounded in Prakhar's real CV and verified proof points.
 *
 * Returns { subject, body, model, isFollowUp }
 */
export async function draftOutreachEmail({
  companyName = "the team",
  domain = "",
  companySummary = "",
  roleMentioned = "AI / ML Engineer",
  contactName = "",
  contactRole = "",
  matchedProofHook = "",
  howToApply = "",
  recentPaper = "",
  signalType = "",
  cvText = "",
  isFollowUp = false,
  previousSubject = "",
  previousBody = "",
  daysSince = 5,
} = {}) {
  const firstName = String(contactName || "")
    .replace(/^(dr\.?|prof\.?|mr\.?|ms\.?|mrs\.?)\s+/i, "")
    .trim()
    .split(/\s+/)[0] || "";
  const greetingName =
    contactName && !/founder|team|hiring/i.test(contactName)
      ? (/^(dr\.?|prof\.?)\s+/i.test(contactName) ? contactName.trim() : firstName)
      : `${companyName} team`;

  const cleanPrevSub = String(previousSubject || "").replace(/^\s*(re:\s*)+/i, "").trim();
  const isResearch = Boolean(recentPaper || howToApply || /research|professor|pi\b|lab/i.test(`${contactRole} ${roleMentioned}`));

  const fallbackSubject = isFollowUp
    ? `Re: ${cleanPrevSub || `${roleMentioned} — ${companyName}`}`
    : isResearch
    ? `Prospective Research Intern / RA — ${companyName}`
    : `${roleMentioned || "AI / ML Engineer"} — ${companyName}`;

  const fallbackBody = isFollowUp
    ? `Hi ${greetingName},\n\nJust following up on my note from ${daysSince} days ago about contributing to ${companyName}${isResearch ? "'s research" : ""}. I know inboxes get busy—happy to share my resume or a quick demo of my edge CV / PyTorch work if relevant.\n\nIf there is someone else on the team I should speak with, I would appreciate a quick pointer.\n\nBest,\nPrakhar Pragyan Chaubey\nhttps://github.com/pieby2`
    : `Hi ${greetingName},\n\nI saw what ${companyName} is building${companySummary ? ` (${companySummary.slice(0, 140)})` : ""} and wanted to reach out directly regarding ${isResearch ? "research intern / RA opportunities" : `${roleMentioned || "AI/ML engineering"} opportunities`}.\n\nI'm a Machine Learning Engineer at Mayonix Innovation (B.Tech CSE 2026) with production experience shipping quantized on-device CV models (YOLOv8/v9 92%+ mAP, sub-100ms TFLite/TensorRT mobile inference), AlphaSense AI (PyTorch TFT + Mamba + FastAPI), and two IEEE publications (WAMS 2025, INCSTIC-2025).${matchedProofHook ? ` Most relevant here: ${matchedProofHook}.` : ""}\n\nCould I share my resume or jump on a quick 15-minute call if there is a fit?\n\nBest,\nPrakhar Pragyan Chaubey\nprakharpragyan1000@gmail.com | +91-8853511579\ngithub.com/pieby2 | linkedin.com/in/prakhar-b045b91ab`;

  if (!hasDeepSeekKey()) {
    return {
      subject: fallbackSubject,
      body: fallbackBody,
      model: "fallback_no_key",
      isFollowUp: Boolean(isFollowUp),
    };
  }

  const verifiedFacts = `
Verified Candidate Profile (use ONLY facts listed here or in the CV below — never invent employers, degrees, metrics, or links):
- Name: Prakhar Pragyan Chaubey
- Email: prakharpragyan1000@gmail.com | Phone: +91-8853511579
- GitHub: github.com/pieby2 | LinkedIn: linkedin.com/in/prakhar-b045b91ab
- Education: B.Tech CSE, ABES Engineering College (Expected July 2026), Ghaziabad, India
- Current Role: Machine Learning Engineer at Mayonix Innovation (Feb 2026 – Present)
- Key Proof Points:
  1. YOLOv8/v9 detection at 92%+ mAP on real-world mobile cameras; TFLite/INT8/FP16 quantization & pruning achieving sub-100ms end-to-end inference on Android/iOS; MobileNetV3-Small & U-Net segmentation.
  2. AlphaSense AI: multi-branch PyTorch system (TFT + Bidirectional Mamba + Stockformer + GAT + HMM + Stable-Baselines3 PPO/A2C/DDPG) deployed with FastAPI on Hugging Face Spaces with Gemini rationales.
  3. Research: IEEE WAMS 2025 (ML-ready Butler Matrix Designer) & INCSTIC-2025 (Log-Gabor + Wavelet CT-MRI Image Fusion).
  4. Stack: Python, C++, CUDA, PyTorch, TensorRT, TensorFlow Lite, ONNX, OpenCV, FastAPI, LangChain, RAG, pgvector, Docker, Kubernetes, AWS, GitHub Actions.
${matchedProofHook ? `- Top Matched Hook for this Target: ${matchedProofHook}` : ""}
`.trim();

  const prompt = isFollowUp
    ? `Write a short, polite, low-pressure follow-up email sent ${daysSince} days after an initial cold outreach email.

## Context
- Recipient: ${contactName || greetingName}${contactRole ? ` (${contactRole})` : ""}
- Organization: ${companyName}${domain ? ` (${domain})` : ""}
- What they do: ${companySummary || "AI startup / lab"}
- Original Email Subject: ${cleanPrevSub || fallbackSubject}
${previousBody ? `- Original Email Excerpt: ${String(previousBody).slice(0, 500)}` : ""}

## Rules
- Length: 35 to 65 words ONLY (2–3 brief, natural sentences).
- Polite, direct, zero guilt-tripping, zero corporate clichés ("circling back", "I hope this email finds you well", "per my last email").
- Ask briefly if they had a chance to review or if there is an update / someone else on the team to reach out to.
- Subject must be "Re: ${cleanPrevSub || fallbackSubject}" (no double "Re:").
- Plain text only (no markdown, no placeholders like [Link]).
- End with:
Best,
Prakhar Pragyan Chaubey
github.com/pieby2

Return ONLY valid JSON:
{
  "subject": "...",
  "body": "..."
}`
    : `Write a sharp, authentic, human cold outreach email tailored specifically to what this ${isResearch ? "research lab / professor" : "company"} builds.

## Target Organization
- Name: ${companyName}${domain ? ` (${domain})` : ""}
- Signal / Type: ${signalType || (isResearch ? "research_lab" : "startup_outreach")}
- What They Build / Focus: ${companySummary || "AI/ML systems"}
${recentPaper ? `- Recent Paper: ${recentPaper}` : ""}
${howToApply ? `- Lab Application Note: ${howToApply}` : ""}
- Role / Ask: ${roleMentioned || (isResearch ? "Research Intern / RA" : "AI / ML Engineer")}
- Recipient: ${contactName || greetingName}${contactRole ? ` (${contactRole})` : ""}

${verifiedFacts}

## Additional CV Context
${String(cvText || "").slice(0, 2200)}

## Rules
- Length: 85 to 135 words max (short enough for a busy founder/PI to read in 15 seconds on a phone).
- Opener: Immediately show you understand what ${companyName} actually does in 1 crisp sentence. NEVER start with "I hope this email finds you well", "My name is...", or "I am writing to express my interest".
- Experience fit: Pick ONLY the 1–2 strongest REAL proof points matching ${companyName}'s focus (and include the Top Matched Hook when natural). Never dump the entire resume and never invent facts or metrics.
- Ask: Politely ask if they have room for ${isResearch ? "a research intern / RA (following their lab process if mentioned)" : "an early-career AI/ML / CV / founding engineer"} and offer to share your resume or do a quick 15-min call.
- Subject line: <= 62 characters, specific and natural (no spammy caps, no emojis).
- Plain text only (no markdown bullets, no brackets like [Company]).
- Signature:
Best,
Prakhar Pragyan Chaubey
prakharpragyan1000@gmail.com | +91-8853511579
github.com/pieby2 | linkedin.com/in/prakhar-b045b91ab

Return ONLY valid JSON:
{
  "subject": "...",
  "body": "..."
}`;

  try {
    const raw = await callDeepSeek(
      [
        {
          role: "system",
          content: "You write concise, high-reply-rate cold emails grounded strictly in real candidate experience. Return strictly valid JSON with keys \"subject\" and \"body\" only.",
        },
        { role: "user", content: prompt },
      ],
      isFollowUp ? 0.4 : 0.45,
      700
    );
    const cleaned = raw.replace(/```json?\n?/gi, "").replace(/```/g, "").trim();
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start !== -1 && end > start) {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } else {
        throw new Error("Non-JSON response");
      }
    }
    const subject = String(parsed.subject || fallbackSubject).trim();
    const body = String(parsed.body || fallbackBody).trim();
    return {
      subject: isFollowUp ? `Re: ${subject.replace(/^\s*(re:\s*)+/i, "").trim()}` : subject,
      body,
      model: MODEL,
      isFollowUp: Boolean(isFollowUp),
    };
  } catch (err) {
    console.warn("[deepseek] draftOutreachEmail fallback:", err.message);
    return {
      subject: fallbackSubject,
      body: fallbackBody,
      model: "fallback_error",
      error: err.message,
      isFollowUp: Boolean(isFollowUp),
    };
  }
}


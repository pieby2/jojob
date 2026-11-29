import { readFileSync } from "fs";

const jobs = JSON.parse(readFileSync("job-pilot/data/jobs.json", "utf8"));

function getJobTimestamp(job) {
  if (job.date_posted) {
    const t = new Date(job.date_posted).getTime();
    if (!isNaN(t)) return t;
  }
  if (job._scannedAt) {
    const t = new Date(job._scannedAt).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

const sorted = [...jobs].sort((a, b) => {
  const timeDiff = getJobTimestamp(b) - getJobTimestamp(a);
  if (timeDiff !== 0) return timeDiff;
  const scanA = a._scannedAt ? new Date(a._scannedAt).getTime() : 0;
  const scanB = b._scannedAt ? new Date(b._scannedAt).getTime() : 0;
  if (scanB !== scanA) return scanB - scanA;
  return (b._id || "").localeCompare(a._id || "");
});

console.log("Total jobs in database:", sorted.length);
console.log("\nTop 5 Most Recent Jobs (Newest on Top):");
sorted.slice(0, 5).forEach((j, i) => {
  console.log(`  ${i + 1}. [Date: ${j.date_posted || "N/A"} | Scanned: ${j._scannedAt?.slice(0, 10)}] ${j.company || j.company_name} — ${j.title}`);
});

console.log("\nBottom 3 Oldest Jobs (Oldest on Bottom):");
sorted.slice(-3).forEach((j, i) => {
  console.log(`  ${i + 1}. [Date: ${j.date_posted || "N/A"} | Scanned: ${j._scannedAt?.slice(0, 10)}] ${j.company || j.company_name} — ${j.title}`);
});

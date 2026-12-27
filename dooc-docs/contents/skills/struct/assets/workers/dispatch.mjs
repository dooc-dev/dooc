import { readFileSync } from "node:fs";

const pool = JSON.parse(readFileSync(new URL("./preview.pool", import.meta.url), "utf8"));
const workers = Array.from({ length: pool.replicas }, (_, index) => ({
    name: `${pool.name}-${index + 1}`,
    jobs: [],
}));

const jobs = ["build", "test", "lint", "package", "report", "archive"];
for (const [index, job] of jobs.entries()) {
    workers[index % workers.length].jobs.push(job);
}
console.log(JSON.stringify(workers, null, 2));

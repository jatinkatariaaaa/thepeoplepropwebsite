// Run after node scripts/index-pages.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chapters} from "../src/app/(admin)/admin/master-guide/chapters.ts";

const files = JSON.parse(readFileSync("src/lib/page-paths.json","utf8"));
const paths = files.map(file => "/" + file.split("/").slice(0,-1).filter(p=>!p.startsWith("(")).join("/"));
const topics = chapters.flatMap(([, , rows]) => rows);
const refs = new Set(topics.flatMap(([,pages]) => pages.split(" ")).filter(p => p && p !== "terminal"));
const matches = (p,ref) => ref.endsWith("/*") ? p.startsWith(ref.slice(0,-1)) : p === ref;
for (const p of paths) assert.ok([...refs].some(r=>matches(p,r)), "Missing guide entry for " + p);
for (const r of refs) assert.ok(paths.some(p=>matches(p,r)), "Stale guide link " + r);
for (const [title,,first,second,check] of topics) assert.ok(title && first && second && check);
console.log("Covered", paths.length, "page templates across", topics.length, "workflows");

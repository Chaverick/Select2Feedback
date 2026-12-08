import { copyFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = resolve(root, "packages/widget/dist/select2feedback.iife.js");
const srcMap = resolve(root, "packages/widget/dist/select2feedback.iife.js.map");

const targets = [
  resolve(root, "apps/demo/vendor"),
  resolve(root, "apps/dashboard/vendor"),
];

for (const dir of targets) {
  mkdirSync(dir, { recursive: true });
  copyFileSync(src, resolve(dir, "select2feedback.iife.js"));
  try {
    copyFileSync(srcMap, resolve(dir, "select2feedback.iife.js.map"));
  } catch {
    // sourcemap optional
  }
}

console.log("Synced select2feedback.iife.js to demo & dashboard vendor directories.");

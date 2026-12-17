import { existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const SRC = path.resolve(process.env.TPP_ROOT ?? ".", "src");
const tryFile = (base) => {
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const p = base + ext;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
};
export async function resolve(specifier, context, next) {
  // Next.js provides these markers itself; in tests they are empty modules.
  if (specifier === "server-only" || specifier === "client-only") return { url: "data:text/javascript,export {}", shortCircuit: true };
  let base = null;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  }
  if (base) {
    const file = tryFile(base);
    if (file) {
      const attrs = file.endsWith(".json") ? { ...context.importAttributes, type: "json" } : context.importAttributes;
      return next(pathToFileURL(file).href, { ...context, importAttributes: attrs });
    }
  }
  try {
    return await next(specifier, context);
  } catch (error) {
    // CommonJS packages without an exports map (next/headers, next/server): add the .js Node wants.
    if (error?.code === "ERR_MODULE_NOT_FOUND" && /^[@a-z]/.test(specifier) && specifier.includes("/") && !specifier.endsWith(".js")) {
      return next(specifier + ".js", context);
    }
    throw error;
  }
}

// JSX modules (certificate image renderer) cannot load under type stripping. Tests never render images, so
// they get a stub that exports the same names; calling a stubbed function throws.
import { readFileSync } from "node:fs";
export async function load(url, context, next) {
  if (url.startsWith("file:") && url.endsWith(".tsx") && !url.includes("admin-context")) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    const names = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_]+)/gm)].map((m) => m[1]);
    const body = names.map((n) => `export const ${n} = (...args) => { throw new Error("stubbed in tests: ${n}"); };`).join("\n");
    return { format: "module", source: body || "export {};", shortCircuit: true };
  }
  return next(url, context);
}

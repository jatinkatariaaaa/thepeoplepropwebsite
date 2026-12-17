// Test-only module resolution for Node's built-in TypeScript support: "@/x" -> src/x, extension-less
// imports, Next's "server-only" marker, and stubs for JSX modules. Use from the repository root:
//   node --experimental-test-module-mocks --experimental-transform-types --import ./tests/support/register.mjs --test tests/<file>.test.ts
import { register } from "node:module";
register(new URL("./hooks.mjs", import.meta.url));

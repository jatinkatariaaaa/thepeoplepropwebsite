import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const paths = [];
function visit(directory) {
  for (const item of readdirSync(join("src/app", directory), {withFileTypes:true})) {
    if (item.isDirectory() && !/^[_@.]/.test(item.name)) visit(directory + item.name + "/");
    if (item.isFile() && /^page\.[jt]sx?$/.test(item.name)) paths.push(directory + item.name);
  }
}

visit("");
writeFileSync("src/lib/page-paths.json", JSON.stringify(paths.sort(), null, 2) + "\n");


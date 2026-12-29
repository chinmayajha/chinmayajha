// Draws the graph into out/. The workflow publishes that folder.
import { mkdir, writeFile } from "node:fs/promises";
import { build } from "./graph.ts";

await mkdir("out", { recursive: true });
for (const [name, svg] of Object.entries(await build("chinmayajha"))) {
  await writeFile(`out/${name}`, svg);
}

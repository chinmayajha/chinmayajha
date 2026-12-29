// Redraws the profile's 3D contribution graph every six hours. The images go to the
// `output` branch as a single commit that is replaced each time, so refreshes
// add no history and don't count as contributions.
import { every, object } from "@boxd/run";
import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "./graph";

const USER = "chinmayajha";
const state = object<{ published?: string }>("profile-graph");

async function update() {
  const files = await build(USER);
  const hash = Bun.hash(JSON.stringify(files)).toString(16);
  if (hash === state.published) return console.log("Graph unchanged.");

  const dir = await mkdtemp(join(tmpdir(), "profile-graph-"));
  try {
    for (const [name, svg] of Object.entries(files)) await Bun.write(join(dir, name), svg);
    await $`git -C ${dir} init -q -b output`;
    await $`git -C ${dir} add .`;
    await $`git -C ${dir} -c user.name=profile-graph -c user.email=profile-graph@users.noreply.invalid commit -qm "Update contribution graph"`;
    await $`git -C ${dir} push -qf ${`https://github.com/${USER}/${USER}.git`} output`;
    state.published = hash;
    console.log("Graph published.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

await update();
every("17 */6 * * *", update);

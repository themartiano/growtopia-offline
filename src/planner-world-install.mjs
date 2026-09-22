import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { normalizeWorldName } from "./local-sandbox.mjs";

// Publish complete files with a no-replace hard link: an existing save (even
// one created after conversion started) always wins. Never touch live caches.
export function installPlannerWorld(dataDirectory, world) {
  if (normalizeWorldName(String(world?.name ?? "")) !== world?.name) throw new Error("Invalid import world name");
  const directory = join(dataDirectory, "worlds");
  mkdirSync(directory, { recursive: true });
  const destination = join(directory, `${world.name}.json`);
  const temporary = join(directory, `.${world.name}.${randomUUID()}.import`);
  let fd, createdTemporary = false;
  try {
    fd = openSync(temporary, "wx", 0o600);
    createdTemporary = true;
    writeFileSync(fd, `${JSON.stringify(world.toJSON())}\n`);
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    try { linkSync(temporary, destination); }
    catch (error) { if (error.code === "EEXIST") return { name: world.name, status: "existing", path: destination }; throw error; }
    let directoryFD;
    try { directoryFD = openSync(directory, "r"); fsyncSync(directoryFD); }
    catch (error) { if (!["EINVAL", "ENOTSUP", "EBADF"].includes(error.code)) throw error; }
    finally { if (directoryFD !== undefined) closeSync(directoryFD); }
    return { name: world.name, status: "installed", path: destination };
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (createdTemporary) unlinkSync(temporary);
  }
}

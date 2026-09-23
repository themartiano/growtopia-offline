import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listLaunchProfiles, parseLaunchProfileOptions, selectLaunchProfile } from "../src/launch-profile.mjs";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";

let picker = null;
let interrupted = null;
for (const [signal, status] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
  process.on(signal, () => {
    interrupted = status;
    if (picker) picker.kill("SIGTERM");
    else process.exit(status);
  });
}

try {
  const options = parseLaunchProfileOptions(process.argv.slice(2), {
    projectRoot: fileURLToPath(new URL("..", import.meta.url)),
  });
  if (options.managedList) console.log(JSON.stringify(new LocalIdentityRegistry(options.dataDirectory).load().identities.map(entry => entry.name)));
  else if (options.list) console.log(JSON.stringify(listLaunchProfiles(options.dataDirectory)));
  else {
    const name = await selectLaunchProfile(options, async (script, args) => {
      return await new Promise((resolve, reject) => {
        picker = execFile("/usr/bin/osascript", ["-e", script, ...args], { maxBuffer: 64 * 1024 }, (error, stdout, stderr) => {
          picker = null;
          if (error) { error.stderr = stderr; reject(error); }
          else resolve(stdout);
        });
      });
    });
    if (name === null) process.exitCode = 130;
    else console.log(name);
  }
} catch (error) {
  if (!interrupted) console.error(`[offline-lab] ${error.message}`);
  process.exitCode = interrupted ?? 2;
}

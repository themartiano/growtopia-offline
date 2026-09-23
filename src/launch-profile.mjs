import { resolve, join } from "node:path";
import { LocalIdentityRegistry, normalizeLocalIdentityName } from "./local-identities.mjs";
import { OFFLINE_NAME } from "./offline-identity.mjs";

export function parseLaunchProfileOptions(args, { projectRoot, cwd = process.cwd() }) {
  const result = { dataDirectory: join(projectRoot, "data"), profileName: null, list: false, managedList: false };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const option = args[index];
    if (seen.has(option)) throw new Error(`Repeated launcher option: ${option}`);
    seen.add(option);
    if (option === "--list") { result.list = true; continue; }
    if (option === "--list-managed") { result.managedList = true; continue; }
    if (!["--state-dir", "--profile"].includes(option)) throw new Error(`Unknown launcher option: ${option}`);
    const value = args[++index];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${option}`);
    if (option === "--state-dir") result.dataDirectory = join(resolve(cwd, value), "data");
    else {
      const normalized = normalizeLocalIdentityName(value);
      if (!normalized) throw new Error("Profile names need 1–32 letters, digits, underscores or hyphens.");
      result.profileName = normalized.name;
    }
  }
  return result;
}

export function listLaunchProfiles(dataDirectory) {
  const identities = new LocalIdentityRegistry(dataDirectory).load().identities;
  return identities.length ? identities.map(entry => entry.name) : [OFFLINE_NAME];
}

const CREATE_PROFILE = "Create New Profile…";
// StandardAdditions dictionary event/parameter codes keep compilation independent
// of the host's localized terminology cache (gtqp/chlt and syso/dlog).
export const PROFILE_PICKER_SCRIPT = `on run argv
  set choices to items 2 thru -1 of argv
  set selected to («event gtqpchlt» choices given «class appr»:"Growtopia Offline", «class prmp»:"Choose a local player. Each player has a separate backpack and profile.", «class inSL»:{item 1 of choices}, «class okbt»:"Play", «class cnbt»:"Cancel")
  if selected is false then return ""
  if item 1 of selected is not item 1 of argv then return item 1 of selected
  set promptText to "New local player name (1–32 letters, digits, _ or -):"
  repeat
    set reply to («event sysodlog» promptText given «class dtxt»:"", «class appr»:"Growtopia Offline", «class btns»:{"Cancel", "Create"}, «class dflt»:"Create", «class cbtn»:"Cancel")
    set profileName to «class ttxt» of reply
    set validName to (length of profileName > 0 and length of profileName < 33)
    repeat with nameCharacter in characters of profileName
      if "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-" does not contain (nameCharacter as text) then set validName to false
    end repeat
    if validName then return profileName
    set promptText to "Please use 1–32 letters, digits, underscores or hyphens. Try again:"
  end repeat
end run`;

// execute receives fixed AppleScript and separate argv values; profile names
// never become executable AppleScript or shell text. Cancel allocates nothing.
export async function selectLaunchProfile(options, execute) {
  const profiles = listLaunchProfiles(options.dataDirectory);
  if (options.profileName) {
    return profiles.find(name => name.toLowerCase() === options.profileName.toLowerCase()) ?? options.profileName;
  }
  let raw;
  try { raw = await execute(PROFILE_PICKER_SCRIPT, [CREATE_PROFILE, ...profiles, CREATE_PROFILE]); }
  catch (error) {
    if (String(error.stderr ?? error.message).includes("(-128)")) return null;
    throw error;
  }
  if (!String(raw).trim()) return null;
  const normalized = normalizeLocalIdentityName(String(raw).trim());
  if (!normalized) throw new Error("Profile names need 1–32 letters, digits, underscores or hyphens.");
  return profiles.find(name => name.toLowerCase() === normalized.key) ?? normalized.name;
}

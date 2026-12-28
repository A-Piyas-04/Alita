// Puts the app on your own phone and connects it to ALITA on this computer: `pnpm phone`.
// The phone hangs on a USB cable, with USB debugging switched on. Emulators are left alone.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const apk = join(root, "alita-local-arm64-v8a.apk");
/** The API and the local Supabase. The app finds both at the phone's own 127.0.0.1. */
const PORTS = [8000, 54321];

const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const sdk = [process.env.ANDROID_HOME, join(root, ".android-sdk")].find(
  (at) => at && existsSync(join(at, "platform-tools")),
);
const adb = (...args) => {
  const command = sdk ? join(sdk, "platform-tools", "adb") : "adb";
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8" });
  if (error) stop("adb is missing. Install Android Studio, or set ANDROID_HOME.");
  return { ok: status === 0, said: `${stdout}${stderr}`.trim() };
};

const phones = adb("devices")
  .said.split(/\r?\n/)
  .map((line) => line.split("\t"))
  .filter(([id, state]) => state && !id.startsWith("emulator-"));
if (!phones.length)
  stop(`No phone found.
1. On the phone: Settings > About phone, tap "Build number" seven times.
2. Settings > System > Developer options: switch on "USB debugging".
3. Connect the cable, answer "Allow" on the phone, and run this again.
If it still isn't found, try another cable: some only charge.`);
if (phones.length > 1) stop("More than one phone is connected. Unplug all but one.");
const [id, state] = phones[0];
if (state !== "device") stop('Unlock the phone, answer "Allow USB debugging", and run this again.');

if (!existsSync(apk)) stop("There is no app to install yet. Run `pnpm apk` first.");
console.log("Installing ALITA. Some phones ask for permission: say yes.");
const installed = adb("-s", id, "install", "-r", apk);
if (!installed.ok) stop(`The phone refused the app:\n${installed.said}`);
for (const port of PORTS) {
  const linked = adb("-s", id, "reverse", `tcp:${port}`, `tcp:${port}`);
  if (!linked.ok) stop(`Couldn't connect the phone to port ${port}:\n${linked.said}`);
}
console.log(`Done. Open ALITA on the phone, with \`pnpm db:start\` and \`pnpm dev\` running here.
Keep the cable in. After unplugging it or restarting the phone, run this again.`);

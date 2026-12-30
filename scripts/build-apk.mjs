// Builds an Android APK on this computer: `pnpm apk`. Free, and without a queue.
// Needs an Android SDK (ANDROID_HOME, or .android-sdk in this folder) and Java 17.
//
//   pnpm apk --hosted              for your phone, talking to the deployed API in .env
//   pnpm apk --arch x86_64         for an emulator on this PC, talking to the local stack
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readEnv } from "./env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const mobile = join(root, "apps", "mobile");
const android = join(mobile, "android");
const windows = process.platform === "win32";
const at = process.argv.indexOf("--arch");
const arch = at > 0 ? process.argv[at + 1] : "arm64-v8a";
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!/^[a-z0-9_,-]+$/.test(arch ?? "")) stop("Use: pnpm apk [--hosted] [--arch arm64-v8a|x86_64]");

/** What the app is told about its server. None of it is secret: every copy of the app carries it. */
const server = {};
if (process.argv.includes("--hosted")) {
  const env = { ...readEnv(), ...process.env };
  for (const [name, from] of Object.entries({
    EXPO_PUBLIC_API_URL: "API_URL",
    EXPO_PUBLIC_SUPABASE_URL: "SUPABASE_URL",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "SUPABASE_PUBLISHABLE_KEY",
  })) {
    if (!env[from]) stop(`Fill in ${from} in .env first.`);
    if (from.endsWith("URL") && !env[from].startsWith("https://"))
      stop(`${from} in .env has to be the deployed https address.`);
    server[name] = env[from];
  }
  if (env.GOOGLE_SERVICES_JSON)
    server.GOOGLE_SERVICES_JSON = resolve(root, env.GOOGLE_SERVICES_JSON);
}

const inside = join(root, ".android-sdk");
const sdk = process.env.ANDROID_HOME || (existsSync(inside) ? inside : null);
if (!sdk) stop("No Android SDK found. Set ANDROID_HOME, or build with EAS. See DEPLOY.md.");
const gradleHome = join(root, ".gradle-home");

const run = (command, cwd) => {
  const { status } = spawnSync(command, {
    cwd,
    shell: true,
    stdio: "inherit",
    env: {
      ...process.env,
      ...server,
      ANDROID_HOME: sdk,
      GRADLE_USER_HOME:
        process.env.GRADLE_USER_HOME || (existsSync(gradleHome) ? gradleHome : undefined),
    },
  });
  if (status) process.exit(status ?? 1);
};

// Windows stops at 260 characters. CMake swaps longer object names for a short code when told to,
// and the app's own compile folder has to start closer to the drive to leave room for that.
const cache = join(root, ".cache");
mkdirSync(cache, { recursive: true });
const init = join(cache, "short-paths.gradle");
const short = join(root, ".cxx").replaceAll("\\", "/");
writeFileSync(
  init,
  `allprojects {
  ["com.android.library", "com.android.application"].each { id ->
    pluginManager.withPlugin(id) {
      android.defaultConfig.externalNativeBuild.cmake.arguments "-DCMAKE_OBJECT_PATH_MAX=245"
    }
  }
  pluginManager.withPlugin("com.android.application") {
    android.externalNativeBuild.cmake.buildStagingDirectory = new File("${short}")
  }
}
`,
);

run("node scripts/wake-word.mjs", root);
run("npx expo prebuild --platform android --no-install", mobile);
run(
  [
    windows ? ".\\gradlew.bat" : "./gradlew",
    // The server addresses are baked into the JavaScript, and Gradle cannot see them change.
    ":app:createBundleReleaseJsAndAssets --rerun",
    ":app:assembleRelease",
    `-PreactNativeArchitectures=${arch}`,
    ...(windows ? ["--init-script", `"${init}"`] : []),
    "--no-daemon",
    "--max-workers=3",
    "--console=plain",
  ].join(" "),
  android,
);
const kind = Object.keys(server).length ? "" : "-local";
const out = join(root, `alita${kind}-${arch.replaceAll(",", "-")}.apk`);
copyFileSync(join(android, "app", "build", "outputs", "apk", "release", "app-release.apk"), out);
console.log(`\nDone: ${out}`);

// Builds an Android APK on this computer: `pnpm apk`. Free, and without a queue.
// Needs an Android SDK (ANDROID_HOME, or .android-sdk in this folder) and Java 17.
//
//   pnpm apk                       for phones, arm64
//   pnpm apk --arch x86_64         for an emulator on a PC
//
// Without EXPO_PUBLIC_API_URL and its two siblings the app talks to the local stack.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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
if (!/^[a-z0-9_,-]+$/.test(arch ?? "")) stop("Use: pnpm apk [--arch arm64-v8a|x86_64]");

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
      ANDROID_HOME: sdk,
      GRADLE_USER_HOME:
        process.env.GRADLE_USER_HOME || (existsSync(gradleHome) ? gradleHome : undefined),
    },
  });
  if (status) process.exit(status ?? 1);
};

// Windows stops at 260 characters. CMake swaps longer object names for a short code when told to.
const cache = join(root, ".cache");
mkdirSync(cache, { recursive: true });
const init = join(cache, "short-paths.gradle");
writeFileSync(
  init,
  `allprojects {
  ["com.android.library", "com.android.application"].each { id ->
    pluginManager.withPlugin(id) {
      android.defaultConfig.externalNativeBuild.cmake.arguments "-DCMAKE_OBJECT_PATH_MAX=240"
    }
  }
}
`,
);

run("npx expo prebuild --platform android --no-install", mobile);
run(
  [
    windows ? "gradlew.bat" : "./gradlew",
    ":app:assembleRelease",
    `-PreactNativeArchitectures=${arch}`,
    ...(windows ? ["--init-script", `"${init}"`] : []),
    "--no-daemon",
    "--max-workers=3",
    "--console=plain",
  ].join(" "),
  android,
);
const out = join(root, `alita-${arch.replaceAll(",", "-")}.apk`);
copyFileSync(join(android, "app", "build", "outputs", "apk", "release", "app-release.apk"), out);
console.log(`\nDone: ${out}`);

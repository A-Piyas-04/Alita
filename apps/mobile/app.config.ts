import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ConfigContext, ExpoConfig } from "expo/config";

const NEEDED = [
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];

/** What `app.json` can't say, because it depends on whose build this is. */
export default ({ config }: ConfigContext): ExpoConfig => {
  const { env } = process;
  if (env.EAS_BUILD_PROFILE) {
    const missing = NEEDED.filter((name) => !env[name]);
    if (missing.length)
      throw new Error(`Set these in the Expo project first: ${missing.join(", ")}`);
  }
  // Only a build for the local stack talks over plain http.
  const plain = !env.EXPO_PUBLIC_API_URL?.startsWith("https://");
  const firebase = env.GOOGLE_SERVICES_JSON ? resolve(env.GOOGLE_SERVICES_JSON) : undefined;
  return {
    ...config,
    name: config.name!,
    slug: config.slug!,
    android: {
      ...config.android,
      ...(firebase && existsSync(firebase) ? { googleServicesFile: firebase } : {}),
    },
    plugins: [
      ...config.plugins!,
      ["expo-build-properties", { android: { usesCleartextTraffic: plain } }],
    ],
  };
};

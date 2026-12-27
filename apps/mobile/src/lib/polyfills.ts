import { getRandomValues, randomUUID } from "expo-crypto";

// Hermes has no Web Crypto. Ids and Supabase's sign-in both want real randomness.
globalThis.crypto ??= {} as Crypto;
globalThis.crypto.getRandomValues ??= getRandomValues as Crypto["getRandomValues"];
globalThis.crypto.randomUUID ??= randomUUID as Crypto["randomUUID"];

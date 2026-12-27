import * as SecureStore from "expo-secure-store";
import { secureStorage } from "./secure";

const mockBox = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => mockBox.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockBox.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockBox.delete(k)),
}));
beforeEach(() => mockBox.clear());

const long = "সেশন🔑".repeat(1500);

test("a long session comes back whole, in pieces the keystore can hold", async () => {
  await secureStorage.setItem("s", long);
  expect(await secureStorage.getItem("s")).toBe(long);
  for (const piece of mockBox.values()) expect(piece.length).toBeLessThanOrEqual(1800);
});

test("a shorter session leaves nothing of the longer one behind", async () => {
  await secureStorage.setItem("s", long);
  await secureStorage.setItem("s", "short");
  expect(await secureStorage.getItem("s")).toBe("short");
  expect(mockBox.size).toBe(2);
  await secureStorage.removeItem("s");
  expect(mockBox.size).toBe(0);
  expect(await secureStorage.getItem("s")).toBeNull();
});

test("a write cut short keeps the last good session", async () => {
  await secureStorage.setItem("s", "good");
  jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error("full"));
  await expect(secureStorage.setItem("s", "new")).rejects.toThrow("full");
  expect(await secureStorage.getItem("s")).toBe("good");
});

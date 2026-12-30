import { router } from "expo-router";
import { Linking } from "react-native";
import { native } from "../../modules/alita-voice";
import { helps, perform } from "./device";

jest.mock("@/lib/api", () => ({ api: {} }));
jest.mock("./api", () => ({ api: {} }));
jest.mock("expo-router", () => ({ router: { navigate: jest.fn() } }));
jest.mock("./notifications", () => ({ device: { read: () => ({ id: "d" }), write: jest.fn() } }));
jest.mock("../../modules/alita-voice", () => ({
  BACKGROUND: "x",
  native: {
    openApp: jest.fn(async (name: string) => (name === "spotify" ? "Spotify" : null)),
    setAlarm: jest.fn(async () => true),
    setTimer: jest.fn(async () => false),
  },
}));
const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
beforeEach(() => {
  open.mockClear();
  helps.write(true);
});

test("opens an app by its name, and says when there is none", async () => {
  expect(await perform({ tool: "device.open_app", args: { app: "spotify" } })).toEqual({
    ok: true,
    words: "Opened Spotify",
  });
  expect((await perform({ tool: "device.open_app", args: { app: "Nope" } })).ok).toBe(false);
});

test("an alarm goes to the clock with its time and name", async () => {
  await perform({ tool: "device.alarm", args: { time: "06:45", label: "Train" } });
  expect(native?.setAlarm).toHaveBeenCalledWith(6, 45, "Train");
  expect((await perform({ tool: "device.timer", args: { minutes: 5 } })).ok).toBe(false);
});

test("a number is only filled in, and only digits of it", async () => {
  await perform({ tool: "device.call", args: { number: "+880 (17) 11-22*33#" } });
  expect(open).toHaveBeenCalledWith("tel:+88017112233");
  await perform({ tool: "device.navigate", args: { place: "New Market, Dhaka" } });
  expect(open).toHaveBeenLastCalledWith("geo:0,0?q=New%20Market%2C%20Dhaka");
});

test("opens web pages and nothing else", async () => {
  await perform({ tool: "device.open_link", args: { url: "https://example.org" } });
  expect(open).toHaveBeenCalledTimes(1);
  for (const url of ["intent://x", "file:///a", "javascript:1", undefined])
    expect((await perform({ tool: "device.open_link", args: { url } })).ok).toBe(false);
  expect((await perform({ tool: "computer.run", args: { script: "x" } })).ok).toBe(false);
  expect(open).toHaveBeenCalledTimes(1);
});

test("switched off means off, except for taking over a conversation", async () => {
  helps.write(false);
  expect((await perform({ tool: "device.open_app", args: { app: "spotify" } })).ok).toBe(false);
  expect((await perform({ tool: "device.continue", args: { conversation: "c1" } })).ok).toBe(true);
  expect(router.navigate).toHaveBeenCalledWith({
    pathname: "/chat",
    params: { conversation: "c1" },
  });
});

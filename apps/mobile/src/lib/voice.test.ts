import { act, renderHook } from "@testing-library/react-native";
import { ExpoSpeechRecognitionModule as Ear } from "expo-speech-recognition";
import { useListening } from "./voice";

const mockHeard = new Map<string, (event: unknown) => void>();
jest.mock("expo-speech-recognition", () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    getSupportedLocales: jest.fn(async () => ({ locales: ["en-US"] })),
    start: jest.fn(),
    abort: jest.fn(),
    addListener: jest.fn((name: string, run: (event: unknown) => void) => {
      mockHeard.set(name, run);
      return { remove: () => mockHeard.delete(name) };
    }),
  },
}));
jest.mock("expo-speech", () => ({
  stop: jest.fn(),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));

const NAMES: string[] = ["Rahim"];
const emit = (name: string, event: unknown = {}) => act(async () => mockHeard.get(name)?.(event));
const result = (transcript: string, isFinal = false) =>
  emit("result", { isFinal, results: [{ transcript }] });

async function listen(lang = "en-US") {
  const onText = jest.fn();
  const hook = await renderHook(() => useListening(lang, NAMES, onText));
  await act(() => hook.result.current.start());
  return { onText, now: () => hook.result.current };
}

beforeEach(() => {
  mockHeard.clear();
  jest.clearAllMocks();
});

test("shows words as they come, and hands them over at the end", async () => {
  const { now, onText } = await listen();
  expect(Ear.start).toHaveBeenCalledWith(expect.objectContaining({ contextualStrings: NAMES }));
  await result("move the");
  expect(now()).toMatchObject({ active: true, text: "move the" });
  await result("Move the demo", true);
  await result("to Friday");
  expect(now().text).toBe("Move the demo to Friday");
  await act(async () => now().stop());
  expect(onText).toHaveBeenCalledWith("Move the demo to Friday");
  expect(now().active).toBe(false);
});

test("a pause doesn't cut anyone off", async () => {
  const { now, onText } = await listen();
  await result("First");
  await emit("error", { error: "no-speech" });
  await emit("end");
  expect(Ear.start).toHaveBeenCalledTimes(2);
  await result("second");
  expect(now()).toMatchObject({ active: true, text: "First second" });
  expect(onText).not.toHaveBeenCalled();
});

test("a recogniser that falls silent without saying so is woken up", async () => {
  jest.useFakeTimers();
  try {
    const { now } = await listen();
    await emit("volumechange", { value: 2 });
    await act(async () => jest.advanceTimersByTime(1000));
    await emit("volumechange", { value: 0 });
    await act(async () => jest.advanceTimersByTime(1500));
    expect(Ear.abort).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(2000));
    expect(Ear.abort).toHaveBeenCalledTimes(1);
    await emit("error", { error: "aborted" });
    await emit("end");
    expect(Ear.start).toHaveBeenCalledTimes(2);
    expect(now()).toMatchObject({ active: true, problem: null });
    await act(async () => now().stop());
  } finally {
    jest.useRealTimers();
  }
});

test("cancelling keeps nothing", async () => {
  const { now, onText } = await listen();
  await result("Never mind");
  await act(async () => now().stop(false));
  expect(onText).not.toHaveBeenCalled();
});

test("without the microphone it says how to allow it", async () => {
  jest.mocked(Ear.requestPermissionsAsync).mockResolvedValueOnce({ granted: false } as never);
  const { now } = await listen();
  expect(now().problem).toMatch(/microphone/);
  expect(Ear.start).not.toHaveBeenCalled();
});

test("without a speech engine it says so, and typing is the way", async () => {
  jest.mocked(Ear.isRecognitionAvailable).mockReturnValueOnce(false);
  const { now } = await listen();
  expect(now().problem).toMatch(/Typing works/);
  expect(Ear.requestPermissionsAsync).not.toHaveBeenCalled();
});

test("a language the phone can't hear is said before listening starts", async () => {
  const { now } = await listen("bn-BD");
  expect(now().problem).toMatch(/language/);
  expect(Ear.start).not.toHaveBeenCalled();
});

test("losing the connection keeps what was already heard", async () => {
  const { now, onText } = await listen();
  await result("Remind me to call");
  await emit("error", { error: "network" });
  expect(now().problem).toMatch(/connection/);
  expect(onText).toHaveBeenCalledWith("Remind me to call");
});

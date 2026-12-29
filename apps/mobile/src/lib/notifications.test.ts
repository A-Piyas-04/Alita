import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import { calls } from "./data";
import { follow } from "./link";
import {
  answer,
  answers,
  device,
  releaseDevice,
  silence,
  syncDevice,
  tellAnswers,
} from "./notifications";
import { ApiError } from "@alita/api-client";

const mockExtra: { eas?: { projectId: string } } = {};
jest.mock("expo-constants", () => ({
  get expoConfig() {
    return { extra: mockExtra };
  },
}));
jest.mock("./link", () => ({ follow: jest.fn() }));
jest.mock("./data", () => ({
  calls: {
    reminders: jest.fn(),
    saveDevice: jest.fn(),
    dropDevice: jest.fn(),
    completeTask: jest.fn(),
    checkIn: jest.fn(),
  },
}));
jest.mock("expo-background-task", () => ({
  registerTaskAsync: jest.fn(),
  unregisterTaskAsync: jest.fn(),
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}));
jest.mock("expo-task-manager", () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => true),
}));
const mockPlanned = new Map<string, unknown>();
jest.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "tap",
  SchedulableTriggerInputTypes: { DATE: "date", TIME_INTERVAL: "timeInterval" },
  setNotificationHandler: jest.fn(),
  registerTaskAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => mockPlanned.clear()),
  getAllScheduledNotificationsAsync: jest.fn(async () => [...mockPlanned.values()]),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => void mockPlanned.delete(id)),
  scheduleNotificationAsync: jest.fn(
    async (n: { identifier: string }) => void mockPlanned.set(n.identifier, n),
  ),
}));

const allowed = jest.mocked(Notifications.getPermissionsAsync);
const token = jest.mocked(Notifications.getExpoPushTokenAsync);
const save = jest.mocked(calls.saveDevice);
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const reminder = (key: string, minutes: number, task_id: string | null = null) => ({
  key,
  title: "Demo",
  body: "In 15 minutes",
  at: at(minutes),
  route: "/today",
  urgent: false,
  task_id,
  check_in: null as string | null,
});

const plan = (...items: ReturnType<typeof reminder>[]) =>
  jest.mocked(calls.reminders).mockResolvedValue({ generated_at: at(0), items });

beforeEach(async () => {
  await releaseDevice();
  answers.write([]);
  jest.clearAllMocks();
  mockPlanned.clear();
  delete mockExtra.eas;
  allowed.mockResolvedValue({ granted: true } as never);
  plan(reminder("block:1", 30, "t1"));
});

test("without permission the phone stays quiet, and the server isn't bothered", async () => {
  allowed.mockResolvedValue({ granted: false } as never);
  expect(await syncDevice()).toBe("none");
  expect(save).not.toHaveBeenCalled();
  expect(mockPlanned.size).toBe(0);
});

test("without push set up, the phone plans its own reminders", async () => {
  expect(await syncDevice()).toBe("local");
  expect(save).toHaveBeenCalledWith(expect.any(String), {
    platform: "android",
    push_mode: "local",
    expo_push_token: null,
  });
  expect([...mockPlanned.keys()]).toEqual(["block:1"]);
  expect(BackgroundTask.registerTaskAsync).toHaveBeenCalled();
});

test("with push, nothing is planned here, so nothing arrives twice", async () => {
  await syncDevice();
  mockExtra.eas = { projectId: "p" };
  token.mockResolvedValue({ data: "ExponentPushToken[x]" } as never);
  expect(await syncDevice()).toBe("remote");
  expect(mockPlanned.size).toBe(0);
  expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalled();

  token.mockRejectedValue(new Error("no connection"));
  expect(await syncDevice()).toBe("remote");
  expect(mockPlanned.size).toBe(0);
});

test("a changed plan replaces the old one, and what's past is left out", async () => {
  await syncDevice();
  plan(reminder("block:2", 60), reminder("block:3", -5));
  await syncDevice();
  expect([...mockPlanned.keys()]).toEqual(["block:2"]);
  expect(save).toHaveBeenCalledTimes(1);
});

test("what the server already decided to say is said once", async () => {
  plan(reminder("notification:9", -5));
  await syncDevice();
  await syncDevice();
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});

let shown = 0;
const response = (actionIdentifier: string, raw = false, more: object = {}) => {
  const data = { task_id: "t1", route: "/planner", ...more };
  const content = raw ? { dataString: JSON.stringify(data) } : { data };
  return {
    actionIdentifier,
    notification: { date: ++shown, request: { identifier: "block:1", content } },
  } as never;
};

test("Done finishes the task, a tap opens the right screen", async () => {
  await answer(response("done"));
  expect(calls.completeTask).toHaveBeenCalledWith("t1");
  expect(follow).not.toHaveBeenCalled();
  await answer(response("tap"));
  expect(follow).toHaveBeenCalledWith("/planner");
});

test("Done works with the app closed, where Android hands over the raw text", async () => {
  await answer(response("done", true));
  expect(calls.completeTask).toHaveBeenCalledWith("t1");
});

test("how it went can be said on the notification itself", async () => {
  plan({ ...reminder("check:1", 30), check_in: "b1" });
  await syncDevice();
  expect(mockPlanned.get("check:1")).toMatchObject({
    content: { categoryIdentifier: "check_in", data: { check_in: "b1" } },
  });
  await answer(response("missed", true, { check_in: "b1" }));
  expect(calls.checkIn).toHaveBeenCalledWith("b1", "missed");
  expect(calls.completeTask).not.toHaveBeenCalled();
});

test("one press counts once, also when Android reports it twice", async () => {
  const press = response("done");
  await Promise.all([answer(press), answer(press)]);
  expect(calls.completeTask).toHaveBeenCalledTimes(1);
});

test("Done without a connection is kept, stops the ringing, and arrives later", async () => {
  await syncDevice();
  jest.mocked(calls.completeTask).mockRejectedValueOnce(new Error("offline"));
  await answer(response("done"));
  expect(answers.read()).toEqual([{ id: "t1", how: "done" }]);
  expect(mockPlanned.size).toBe(0);
  expect(BackgroundTask.registerTaskAsync).toHaveBeenLastCalledWith("alita-reminders", {
    minimumInterval: 15,
  });
  plan();
  await syncDevice();
  expect(calls.completeTask).toHaveBeenCalledTimes(2);
  expect(answers.read()).toEqual([]);
});

test("an answer that no longer matters doesn't hold up the others", async () => {
  jest.mocked(calls.completeTask).mockRejectedValueOnce(new Error("offline"));
  await answer(response("done"));
  jest.mocked(calls.completeTask).mockRejectedValueOnce(new ApiError("not_found", "Gone.", 404));
  await answer(response("missed", false, { check_in: "b1" }));
  await tellAnswers();
  expect(calls.checkIn).toHaveBeenCalledWith("b1", "missed");
  expect(answers.read()).toEqual([]);
});

test("a session that ended elsewhere leaves nothing ringing", async () => {
  await syncDevice();
  await silence();
  expect(mockPlanned.size).toBe(0);
  expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalled();
});

test("In an hour survives the next refresh of the plan", async () => {
  await answer(response("later"));
  await syncDevice();
  expect([...mockPlanned.keys()].sort()).toEqual(["block:1", "later:block:1"]);
});

test("signing out leaves no reminder and no device behind", async () => {
  await syncDevice();
  await releaseDevice();
  expect(mockPlanned.size).toBe(0);
  expect(calls.dropDevice).toHaveBeenCalled();
  expect(device.read()).toMatchObject({ id: "", mode: "none" });
});

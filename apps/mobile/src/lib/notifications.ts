import { HOW_IT_WENT, newId } from "@alita/api-client";
import * as BackgroundTask from "expo-background-task";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { calls } from "./data";
import { follow } from "./link";
import { createStored, hydrate } from "./stored";

type Mode = "remote" | "local" | "none";

/** What this phone is to the server. `offered` is whether reminders were ever suggested here. */
export const device = createStored<{ id: string; mode: Mode; offered: boolean }>("device", {
  id: "",
  mode: "none",
  offered: false,
});

const REFILL = "alita-reminders";
const ANSWER = "alita-notification-answer";
const LATER = "later:";
const AN_HOUR = 3600;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Channels and buttons. Android wants them in place before the first notification. */
export async function prepare() {
  await Notifications.setNotificationChannelAsync("default", {
    name: "Reminders and briefs",
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync("urgent", {
    name: "Things that can't wait",
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationCategoryAsync("task", [
    { identifier: "done", buttonTitle: "Done", options: { opensAppToForeground: false } },
    { identifier: "later", buttonTitle: "In an hour", options: { opensAppToForeground: false } },
  ]);
  await Notifications.setNotificationCategoryAsync(
    "check_in",
    HOW_IT_WENT.map(({ value, label }) => ({
      identifier: value,
      buttonTitle: label,
      options: { opensAppToForeground: false },
    })),
  );
}

// ---------------------------------------------------------------- one mode, never both
/** Push needs a Firebase setup in the build. Without one the phone reminds on its own. */
async function pushToken(): Promise<string | null> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return null;
  try {
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}

/** What the server has already decided to say. Shown at once, and once. */
const SAID = "notification:";
const told = createStored<string[]>("told", []);

/** The next two days, straight from the server's plan. Replaces what was there before. */
export async function refill() {
  const { items } = await calls.reminders();
  await clearPlanned();
  const now = Date.now();
  for (const r of items) {
    const date = new Date(r.at);
    const said = r.key.startsWith(SAID);
    if (said ? told.read().includes(r.key) : date.getTime() <= now) continue;
    const channelId = r.urgent ? "urgent" : "default";
    await Notifications.scheduleNotificationAsync({
      identifier: r.key,
      content: {
        title: r.title,
        body: r.body,
        data: { route: r.route, task_id: r.task_id, check_in: r.check_in },
        categoryIdentifier: r.check_in ? "check_in" : r.task_id ? "task" : undefined,
      },
      trigger: said
        ? { channelId }
        : { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId },
    });
    if (said) told.write([...told.read().slice(-99), r.key]);
  }
}
async function clearPlanned() {
  for (const { identifier } of await Notifications.getAllScheduledNotificationsAsync())
    if (!identifier.startsWith(LATER))
      await Notifications.cancelScheduledNotificationAsync(identifier);
}

/** What the server heard from this run of the app, so it isn't told the same thing twice. */
let announced = "";

/** Tells the server how to reach this phone, then sets the phone up to match. */
export async function syncDevice(): Promise<Mode> {
  const was = device.read();
  const id = was.id || newId();
  const { granted } = await Notifications.getPermissionsAsync();
  const token = granted ? await pushToken() : null;
  // Missing a token once, say without a connection, doesn't undo a working setup.
  if (granted && !token && was.mode === "remote") return was.mode;
  const mode: Mode = !granted ? "none" : token ? "remote" : "local";
  const news = [id, mode, token].join(" ");
  if (news !== announced && (mode !== "none" || was.mode !== "none")) {
    await calls.saveDevice(id, { platform: "android", push_mode: mode, expo_push_token: token });
    announced = news;
  }
  device.write({ ...device.read(), id, mode });
  if (mode === "local") {
    await refill();
    await BackgroundTask.registerTaskAsync(REFILL, { minimumInterval: 60 });
  } else {
    await clearPlanned();
    await stopRefilling();
  }
  return mode;
}
async function stopRefilling() {
  if (await TaskManager.isTaskRegisteredAsync(REFILL))
    await BackgroundTask.unregisterTaskAsync(REFILL);
}

/** Asks Android, once the user has said they'd like reminders. */
export async function turnOn(): Promise<"on" | "blocked"> {
  const { granted } = await Notifications.requestPermissionsAsync();
  device.write({ ...device.read(), offered: true });
  await syncDevice();
  return granted ? "on" : "blocked";
}

/** Signing out: this phone stops hearing about the account. */
export async function releaseDevice() {
  const { id, mode } = device.read();
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
    await stopRefilling();
    if (id && mode !== "none") await calls.dropDevice(id);
  } catch {
    // Without a connection the server finds the token dead at its next try.
  }
  announced = "";
  device.write({ id: "", mode: "none", offered: false });
}

// ---------------------------------------------------------------- what the user does with one
type Response = Notifications.NotificationResponse;
type Payload = { route?: unknown; task_id?: unknown; check_in?: unknown };

/** With the app closed Android hands over the payload as text. The library unpacks it only later. */
function payload({ content }: Response["notification"]["request"]): Payload {
  const text = (content as { dataString?: unknown }).dataString;
  return typeof text === "string" ? (JSON.parse(text) as Payload) : (content.data ?? {});
}

/** In the background Android reports one press twice: to the task below and to the open app. */
const pressed = new Set<string>();
export async function answer(response: Response) {
  const { actionIdentifier, notification } = response;
  const press = [actionIdentifier, notification.request.identifier, notification.date].join(" ");
  if (pressed.has(press)) return;
  pressed.add(press);
  try {
    await act(response);
  } catch (error) {
    pressed.delete(press);
    throw error;
  }
}

async function act({ actionIdentifier, notification }: Response) {
  const { content, identifier } = notification.request;
  const data = payload(notification.request);
  const task = data.task_id;
  const how = HOW_IT_WENT.find((h) => h.value === actionIdentifier)?.value;
  if (how && typeof data.check_in === "string") {
    await calls.checkIn(data.check_in, how);
    await Notifications.dismissNotificationAsync(identifier);
    return;
  }
  if (actionIdentifier === "done" && typeof task === "string") {
    await calls.completeTask(task);
    await Notifications.dismissNotificationAsync(identifier);
  } else if (actionIdentifier === "later") {
    await Notifications.scheduleNotificationAsync({
      identifier: LATER + identifier.replace(LATER, ""),
      content: {
        title: content.title,
        body: content.body,
        data,
        categoryIdentifier: content.categoryIdentifier ?? undefined,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: AN_HOUR,
        channelId: "default",
      },
    });
    await Notifications.dismissNotificationAsync(identifier);
  } else if (actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) follow(data.route);
}

// Android starts these without any screen, so they live in this file's top level.
TaskManager.defineTask(REFILL, async () => {
  await hydrate();
  try {
    if (device.read().mode === "local") await refill();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
TaskManager.defineTask<Notifications.NotificationTaskPayload>(ANSWER, async ({ data }) => {
  if (!("actionIdentifier" in data)) return;
  if (data.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  await hydrate();
  await answer(data).catch(() => undefined);
});
Notifications.registerTaskAsync(ANSWER).catch(() => undefined);

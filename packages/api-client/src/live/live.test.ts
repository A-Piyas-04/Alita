import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ear, EarEvents } from "../ear";
import { called, commandOf } from "./commands";
import { deviceEngine } from "./device";
import { isEcho, patience } from "./endpoint";
import { type EngineEvents, type EngineRun, NoMicrophone, type VoiceEngine } from "./engine";
import { type LiveSound, liveEngine } from "./google";
import { type VoicePorts, createVoiceSession } from "./session";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("orders the device obeys by itself", () => {
  it.each([
    ["Stop.", { do: "stop" }],
    ["ALITA, stop talking please", { do: "stop" }],
    ["থামো", { do: "stop" }],
    ["Okay, close that", { do: "close" }],
    ["scroll down", { do: "scroll", to: "down" }],
    ["go to the bottom", { do: "scroll", to: "bottom" }],
    ["Open my planner", { do: "go", screen: "planner" }],
    ["Brain dump mode", { do: "mode", mode: "dump" }],
    ["That's it!", { do: "done" }],
  ])("%s", (said, order) => expect(commandOf(said)).toEqual(order));

  it.each([
    "Stop the newspaper subscription",
    "Close the deal with Rafi",
    "Open an account",
    "I'm done with the report",
    "go to the gym tomorrow",
  ])("leaves “%s” to ALITA", (said) => expect(commandOf(said)).toBeNull());
});

it("knows when it is called, and nothing else", () => {
  expect(called("so okay, aleeta, what's next?")).toBe(true);
  expect(called("Hey ALITA")).toBe(true);
  expect(called("ALITA is my assistant")).toBe(false);
  expect(called("hey a little more")).toBe(false);
});

describe("when a sentence is over", () => {
  it("waits longer after a word nobody ends on", () => {
    expect(patience("I have a meeting and", "live")).toBeGreaterThan(
      2 * patience("I have a meeting at eleven.", "live"),
    );
    expect(patience("So I was thinking about it", "dump")).toBeGreaterThanOrEqual(4000);
  });
  it("knows her own voice, also when a word was misheard", () => {
    const saying = "You have two things today. The dentist is at three.";
    expect(isEcho("you have two things to day the dentist", saying)).toBe(true);
    expect(isEcho("wait no move it to four", saying)).toBe(false);
    expect(isEcho("move the dentist to four", saying)).toBe(false);
  });
});

// ---------------------------------------------------------------- the session
function setup(answer: VoicePorts["ask"] = async () => ({ say: "Done." })) {
  let events!: EngineEvents;
  const spoken: string[] = [];
  const run: EngineRun = {
    say: (t) => void spoken.push(t),
    hush: vi.fn(),
    settle: vi.fn(async () => undefined),
    mute: vi.fn(),
    setMode: vi.fn(),
    stop: vi.fn(),
  };
  const engine: VoiceEngine = {
    name: "live",
    open: async (_, e) => {
      events = e;
      return run;
    },
  };
  const ports: VoicePorts = {
    engines: [engine],
    ask: vi.fn(answer),
    command: vi.fn(),
    keep: vi.fn(),
  };
  const session = createVoiceSession(ports);
  return { session, ports, run, spoken, hear: (t: string) => events.onTurn(t), at: () => events };
}

describe("a conversation", () => {
  it("shows what is really happening", async () => {
    let finish!: (v: { say: string }) => void;
    const t = setup((_, { onStep }) => {
      onStep({ step: "asking", detail: "Planning" });
      return new Promise((r) => (finish = r));
    });
    expect(t.session.read().phase).toBe("off");
    await t.session.start();
    expect(t.session.read().phase).toBe("listening");
    const answer = t.hear("how does my week look");
    expect(t.session.read()).toMatchObject({ phase: "working", heard: "how does my week look" });
    finish({ say: "Full." });
    expect(await answer).toBe("Full.");
    t.at().onSpeaking(true);
    expect(t.session.read().phase).toBe("speaking");
    t.at().onSpeaking(false);
    expect(t.session.read().phase).toBe("listening");
    t.session.mute(true);
    expect(t.session.read().phase).toBe("muted");
  });

  it("says nothing of an answer they talked past", async () => {
    const finish: ((v: { say: string }) => void)[] = [];
    const t = setup(() => new Promise((r) => finish.push(r)));
    await t.session.start();
    const first = t.hear("plan my day");
    const second = t.hear("no wait, my evening");
    finish[1]!({ say: "Evening is free." });
    finish[0]!({ say: "Your day is full." });
    expect(await first).toBe("");
    expect(await second).toBe("Evening is free.");
    expect(t.session.read().phase).toBe("listening");
  });

  it("obeys at once, without asking anyone", async () => {
    const t = setup();
    await t.session.start();
    expect(await t.hear("Stop")).toBe("");
    expect(t.run.hush).toHaveBeenCalled();
    await t.hear("open the planner");
    expect(t.ports.command).toHaveBeenCalledWith({ do: "go", screen: "planner" });
    expect(t.ports.ask).not.toHaveBeenCalled();
  });

  it("collects a brain dump and sends it as one", async () => {
    const t = setup(async () => ({ say: "Sorted." }));
    await t.session.start();
    expect(await t.hear("brain dump mode")).toContain("won't interrupt");
    expect(await t.hear("so there is the report")).toBe("");
    expect(await t.hear("and mum's birthday")).toBe("");
    expect(t.session.read().heard).toBe("so there is the report and mum's birthday");
    expect(await t.hear("That's it.")).toBe("Sorted.");
    expect(t.ports.ask).toHaveBeenCalledTimes(1);
    expect(vi.mocked(t.ports.ask).mock.calls[0]![0]).toBe(
      "so there is the report and mum's birthday",
    );
    expect(t.session.read().mode).toBe("live");
  });

  it("keeps what was said when a dump is broken off", async () => {
    const t = setup();
    await t.session.start("dump");
    await t.hear("half a thought");
    t.session.stop();
    expect(t.ports.keep).toHaveBeenLastCalledWith("half a thought");
  });

  it("ends a quick command after the answer, but not after a question", async () => {
    const answers = [{ say: "Which Friday?" }, { say: "Done." }];
    const t = setup(async () => answers.shift()!);
    await t.session.start("quick");
    await t.hear("move it to friday");
    t.at().onSpeaking(true);
    t.at().onSpeaking(false);
    expect(t.session.read().phase).toBe("listening");
    await t.hear("the next one");
    t.at().onSpeaking(true);
    t.at().onSpeaking(false);
    expect(t.session.read().phase).toBe("off");
  });

  it("goes on with the next engine when one fails, and says why when none is left", async () => {
    const t = setup();
    const second = vi.fn(async () => null);
    (t.ports.engines as VoiceEngine[]).push({ name: "device", open: second });
    await t.session.start();
    t.at().onFailed("The live voice was cut off.");
    await pass(0);
    expect(second).toHaveBeenCalled();
    expect(t.session.read()).toMatchObject({
      phase: "off",
      problem: "The live voice was cut off.",
    });
  });

  it("takes the words still in the air along when a brain dump is finished by hand", async () => {
    const t = setup();
    vi.mocked(t.run.settle).mockImplementation(async () => void t.hear("and the bank"));
    await t.session.start("dump");
    expect(await t.hear("the report")).toBe("");
    await t.session.finishDump();
    expect(t.ports.ask).toHaveBeenCalledTimes(1);
    expect(t.ports.ask).toHaveBeenCalledWith("the report and the bank", expect.anything());
    expect(t.spoken).toEqual(["Done."]);
  });

  it("waits for permission until something else is said", async () => {
    const t = setup(async () => ({ say: "Shall I?", asksPermission: true }));
    await t.session.start();
    await t.hear("write to Rafi");
    expect(t.session.read().phase).toBe("permission");
  });

  it("ends by itself when nobody is there", async () => {
    const t = setup();
    await t.session.start();
    await pass(4 * 60_000 + 10);
    expect(t.session.read().phase).toBe("off");
    expect(t.run.stop).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- the live model
class Line {
  static all: Line[] = [];
  readyState = 0;
  sent: Record<string, never>[] = [];
  binaryType = "";
  onopen?: () => void;
  onclose?: (() => void) | null;
  onerror?: (() => void) | null;
  onmessage?: (e: { data: unknown }) => void;
  constructor(readonly url: string) {
    Line.all.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text) as Record<string, never>);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
    this.get({ setupComplete: {} });
  }
  get(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}
function live(refuse = false) {
  Line.all = [];
  let piece!: (s: string) => void;
  let level!: (l: number) => void;
  let playing!: (on: boolean) => void;
  const speaker = {
    play: vi.fn(),
    stop: vi.fn(),
    duck: vi.fn(),
    onPlaying: (l: (on: boolean) => void) => void (playing = l),
  };
  const mic = { stop: vi.fn(), mute: vi.fn() };
  const sound: LiveSound = {
    speaker,
    listen: async (p, l) => {
      if (refuse) throw new NoMicrophone("not allowed");
      piece = p;
      level = l;
      return mic;
    },
  };
  const events: EngineEvents = {
    onHeard: vi.fn(),
    onTurn: vi.fn(async () => "You have two things."),
    onSaying: vi.fn(),
    onSpeaking: vi.fn(),
    onInterrupted: vi.fn(),
    onLevel: vi.fn(),
    onReconnecting: vi.fn(),
    onFailed: vi.fn(),
  };
  const openPass = vi.fn(async () => ({
    url: "wss://x.dev/live",
    token: "auth_tokens/a",
    model: "m",
    expires_at: "",
  }));
  const engine = liveEngine(sound, openPass, (url) => new Line(url) as unknown as WebSocket);
  const opened = engine.open("live", events);
  return {
    ...{ events, speaker, mic, openPass, opened },
    speak: (s: string) => piece(s),
    loud: (l: number) => level(l),
    play: (on: boolean) => playing(on),
  };
}
const call = {
  toolCall: { functionCalls: [{ id: "1", name: "ask_alita", args: { message: "hi" } }] },
};

describe("the live model", () => {
  it("only passes sentences on and says what comes back", async () => {
    const t = live();
    await pass(0);
    const line = Line.all[0]!;
    expect(line.url).toBe("wss://x.dev/live?access_token=auth_tokens%2Fa");
    t.speak("early"); // before the line is open
    line.open();
    expect(await t.opened).not.toBeNull();
    expect(line.sent[0]).toEqual({ setup: { model: "models/m" } });
    expect(line.sent[1]).toMatchObject({ realtimeInput: { audio: { data: "early" } } });
    line.get({ serverContent: { inputTranscription: { text: "hi" } } });
    line.get(call);
    await pass(0);
    expect(t.events.onTurn).toHaveBeenCalledWith("hi");
    expect(line.sent.at(-1)).toEqual({
      toolResponse: {
        functionResponses: [
          { id: "1", name: "ask_alita", response: { say: "You have two things." } },
        ],
      },
    });
    line.get({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "pcm" } }] } } });
    expect(t.speaker.play).toHaveBeenCalledWith("pcm");
  });

  it("falls silent the moment somebody talks over her", async () => {
    const t = live();
    await pass(0);
    Line.all[0]!.open();
    await t.opened;
    t.play(true);
    for (let i = 0; i < 3; i += 1) t.loud(0.5);
    expect(t.speaker.duck).toHaveBeenLastCalledWith(true); // three pieces, 120 ms
    Line.all[0]!.get({ serverContent: { interrupted: true } });
    expect(t.speaker.stop).toHaveBeenCalled();
    expect(t.events.onInterrupted).toHaveBeenCalled();
  });

  it("passes on a sentence the model forgot about", async () => {
    const t = live();
    await pass(0);
    const line = Line.all[0]!;
    line.open();
    await t.opened;
    line.get({ serverContent: { inputTranscription: { text: "okay stop" } } });
    line.get({ serverContent: { turnComplete: true } });
    await pass(1_600);
    expect(t.events.onTurn).toHaveBeenCalledWith("okay stop");
    expect(line.sent.at(-1)).toEqual({
      realtimeInput: { text: "<say>You have two things.</say>" },
    });
  });

  it("hands over the last sentence once, whether the model is quick or not", async () => {
    const t = live();
    await pass(0);
    const line = Line.all[0]!;
    line.open();
    const run = (await t.opened)!;
    line.get({ serverContent: { inputTranscription: { text: "hi" } } });
    const settled = run.settle();
    expect(line.sent.at(-1)).toEqual({ realtimeInput: { audioStreamEnd: true } });
    await pass(2_000);
    await settled;
    expect(t.events.onTurn).toHaveBeenCalledWith("hi");
    line.get(call); // the same sentence, late
    await pass(0);
    expect(t.events.onTurn).toHaveBeenCalledTimes(1);
  });

  it("doesn't ask twice when the model passes a sentence on twice", async () => {
    const t = live();
    const answers: ((say: string) => void)[] = [];
    vi.mocked(t.events.onTurn).mockImplementation(() => new Promise((r) => answers.push(r)));
    await pass(0);
    const line = Line.all[0]!;
    line.open();
    await t.opened;
    const says = (id: string, message: string) =>
      line.get({ toolCall: { functionCalls: [{ id, name: "ask_alita", args: { message } }] } });
    const hears = (text: string) => line.get({ serverContent: { inputTranscription: { text } } });
    hears("Call my brother");
    says("1", "Call my brother.");
    hears("Call my");
    hears(" brother."); // written down late
    says("2", "call my brother");
    line.get({ serverContent: { turnComplete: true } });
    await pass(2_000);
    expect(t.events.onTurn).toHaveBeenCalledTimes(1);
    answers[0]!("Noted.");
    await pass(5_000);
    // Really said again, once it was answered.
    hears("Call my brother");
    says("3", "Call my brother.");
    expect(t.events.onTurn).toHaveBeenCalledTimes(2);
  });

  it("loses no word and no answer when the line breaks", async () => {
    const t = live();
    let answer!: (say: string) => void;
    vi.mocked(t.events.onTurn).mockImplementation(() => new Promise((r) => (answer = r)));
    await pass(0);
    Line.all[0]!.open();
    await t.opened;
    Line.all[0]!.get(call);
    Line.all[0]!.close();
    expect(t.events.onReconnecting).toHaveBeenLastCalledWith(true);
    t.speak("meanwhile");
    await pass(0);
    const next = Line.all[1]!;
    next.open();
    await pass(0);
    expect(t.events.onReconnecting).toHaveBeenLastCalledWith(false);
    expect(next.sent[1]).toMatchObject({ realtimeInput: { audio: { data: "meanwhile" } } });
    answer("Here it is.");
    await pass(0);
    expect(next.sent.at(-1)).toEqual({ realtimeInput: { text: "<say>Here it is.</say>" } });
  });

  it("moves to a new line in a quiet moment when the old one is about to end", async () => {
    const t = live();
    await pass(0);
    const [old] = Line.all as [Line];
    old.open();
    await t.opened;
    t.play(true);
    old.get({ goAway: { timeLeft: "50s" } });
    await pass(0);
    expect(Line.all).toHaveLength(1);
    t.play(false);
    await pass(0);
    Line.all[1]!.open();
    await pass(0);
    expect(old.readyState).toBe(3);
    expect(t.events.onReconnecting).not.toHaveBeenCalled();
  });

  it("gives up after a few tries, so the device can take over", async () => {
    const t = live();
    await pass(0);
    Line.all[0]!.open();
    await t.opened;
    t.openPass.mockRejectedValue(new Error("no"));
    Line.all[0]!.close();
    await pass(6_000);
    expect(t.events.onFailed).toHaveBeenCalled();
    expect(t.mic.stop).toHaveBeenCalled();
  });

  it("says so when the microphone isn't allowed", async () => {
    const t = live(true);
    const refused = expect(t.opened).rejects.toBeInstanceOf(NoMicrophone);
    await pass(0);
    Line.all[0]!.open();
    await refused;
  });
});

// ---------------------------------------------------------------- the device alone
describe("the device's own ears and voice", () => {
  function device(answer = "It is at three.") {
    let ear!: EarEvents;
    const starts = vi.fn();
    const hearing: Ear = {
      blind: false,
      start: async (_, e) => {
        ear = e;
        starts();
        return { stop: async () => "", cancel: () => {} };
      },
    };
    let finish: (() => void) | undefined;
    const mouth = {
      speak: vi.fn(() => new Promise<void>((r) => (finish = r))),
      stop: vi.fn(() => finish?.()),
    };
    const events: EngineEvents = {
      onHeard: vi.fn(),
      onTurn: vi.fn(async () => answer),
      onSaying: vi.fn(),
      onSpeaking: vi.fn(),
      onInterrupted: vi.fn(),
      onLevel: vi.fn(),
      onReconnecting: vi.fn(),
      onFailed: vi.fn(),
    };
    const engine = deviceEngine(
      () => hearing,
      mouth,
      () => ({ lang: "en-US" }),
    );
    return { engine, events, mouth, starts, hear: (t: string) => ear.onText(t, false) };
  }

  it("hears when a sentence is over, answers, and goes on listening", async () => {
    const t = device();
    await t.engine.open("live", t.events);
    t.hear("when is the dentist?");
    await pass(700);
    expect(t.events.onTurn).not.toHaveBeenCalled();
    await pass(200);
    expect(t.events.onTurn).toHaveBeenCalledWith("when is the dentist?");
    expect(t.mouth.speak).toHaveBeenCalledWith("It is at three.");
    expect(t.starts).toHaveBeenCalledTimes(2);
  });

  it("doesn't hear itself, and stops for somebody else", async () => {
    const t = device();
    await t.engine.open("live", t.events);
    t.hear("when is the dentist?");
    await pass(900);
    t.hear("it is at three");
    expect(t.mouth.stop).not.toHaveBeenCalled();
    t.hear("no the other one");
    expect(t.mouth.stop).toHaveBeenCalled();
    expect(t.events.onInterrupted).toHaveBeenCalled();
  });

  it("can't without words while they are spoken", async () => {
    const t = device();
    const blind = deviceEngine(
      () => ({ blind: true, start: async () => null }),
      t.mouth,
      () => ({ lang: "en-US" }),
    );
    expect(await blind.open("live", t.events)).toBeNull();
  });
});

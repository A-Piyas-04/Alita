import type { components } from "../schema";
import type { VoiceMode } from "./commands";
import { type EngineEvents, type EngineRun, NoMicrophone, type VoiceEngine } from "./engine";

type Pass = components["schemas"]["VoiceSession"];

/** Sound in and out of a device. Pieces are base64, 16-bit little-endian, one channel. */
export interface LiveSound {
  /** 16,000 samples a second, a piece every 40 ms or so. Throws `NoMicrophone` when refused. */
  listen: (onPiece: (sound: string) => void, onLevel: (level: number) => void) => Promise<LiveMic>;
  speaker: LiveSpeaker;
}
export interface LiveMic {
  stop: () => void;
  mute: (muted: boolean) => void;
}
export interface LiveSpeaker {
  /** 24,000 samples a second, played one after the other. */
  play: (sound: string) => void;
  /** Silence at once, and whatever was waiting is thrown away. */
  stop: () => void;
  /** Softer, while it isn't sure yet that somebody is talking over her. */
  duck: (on: boolean) => void;
  /** Called when it starts and when everything has been played. */
  onPlaying: (listener: (playing: boolean) => void) => void;
}

interface Call {
  id: string;
  name: string;
  args?: { message?: string };
}
interface Incoming {
  setupComplete?: object;
  toolCall?: { functionCalls?: Call[] };
  toolCallCancellation?: { ids?: string[] };
  goAway?: object;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: { parts?: { inlineData?: { data?: string } }[] };
  };
}

const OPENS_WITHIN = 8_000;
/** Kept while there is no connection, so not a word is lost: about ten seconds. */
const KEPT_PIECES = 250;
const TRIES = [200, 1_000, 3_000];
/** The words of a sentence may arrive after the sentence itself was passed on, but not much later. */
const WORDS_LATE = 5_000;
/** She heard a sentence and didn't pass it on. */
const FORGOTTEN = 1_500;
/** Pieces in a row this loud, over her own voice, are somebody talking. */
const OVER_HER = 0.22;
const IN_A_ROW = 3;
const LET_GO = 700;
/** Finishing by hand waits this long for the last sentence. */
const LAST_WORDS = 2_000;
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const LOST = "The live voice was cut off.";

function read(data: unknown): Incoming {
  if (typeof data === "string") return JSON.parse(data) as Incoming;
  const bytes = new Uint8Array(data as ArrayBuffer);
  if (typeof TextDecoder !== "undefined")
    return JSON.parse(new TextDecoder().decode(bytes)) as Incoming;
  let hex = "";
  for (const b of bytes) hex += `%${b.toString(16).padStart(2, "0")}`;
  return JSON.parse(decodeURIComponent(hex)) as Incoming;
}

/**
 * The live model as her ears and her voice. It hears, decides when a sentence is over, stops when
 * somebody talks over her, and speaks. What to answer comes from `onTurn`, never from the model.
 */
export function liveEngine(
  sound: LiveSound,
  openPass: (mode: VoiceMode) => Promise<Pass>,
  connect: (url: string) => WebSocket = (url) => new WebSocket(url),
): VoiceEngine {
  return {
    name: "live",
    open: async (mode, events) => {
      const pass = await openPass(mode);
      const talk = conversation(sound, openPass, connect, events, mode);
      return (await talk.begin(pass)) ? talk.run : null;
    },
  };
}

function conversation(
  sound: LiveSound,
  openPass: (mode: VoiceMode) => Promise<Pass>,
  connect: (url: string) => WebSocket,
  events: EngineEvents,
  first: VoiceMode,
) {
  let mode = first;
  let socket: WebSocket | null = null;
  let mic: LiveMic | null = null;
  let over = false;
  let muted = false;
  let kept: string[] = [];
  let heard = "";
  let saying = "";
  let answering = 0;
  let playing = false;
  let handedOver: (() => void) | null = null;
  let late = "";
  let handedAt = 0;
  let last = ""; // what went to her brain last, to know it when it comes again
  let wantsMove = false;
  let moving = false;
  let loud = 0;
  let ducked: ReturnType<typeof setTimeout> | undefined;
  let forgotten: ReturnType<typeof setTimeout> | undefined;
  const cancelled = new Set<string>();

  const send = (what: object, on = socket) => {
    if (on?.readyState !== 1) return false;
    on.send(JSON.stringify(what));
    return true;
  };
  const piece = (data: string) =>
    send({ realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } } });
  const say = (text: string) => {
    if (text) send({ realtimeInput: { text: `<say>${text}</say>` } });
  };
  /**
   * The model sometimes passes the same sentence on twice, most of all while an answer is on its
   * way. Somebody who really says it again is heard saying it again.
   */
  const again = (text: string) =>
    Boolean(last) &&
    plain(last).includes(plain(text)) &&
    (answering > 0 || plain(heard).length < plain(text).length * 0.6);
  const hand = (text: string) => {
    clearTimeout(forgotten);
    heard = late = "";
    last = text;
    handedAt = Date.now();
    return events.onTurn(text);
  };

  async function pass(call: Call, from: WebSocket) {
    const text = call.args?.message?.trim() || heard;
    const turn = again(text) ? Promise.resolve("") : hand(text);
    answering += 1;
    handedOver?.();
    const answer = await turn;
    answering -= 1;
    if (over || cancelled.delete(call.id)) return;
    const reply = { id: call.id, name: call.name, response: { say: answer } };
    // The line may have changed while she was thinking. Then the new one says it.
    const told = from === socket && send({ toolResponse: { functionResponses: [reply] } }, from);
    if (!told) say(answer);
    if (!answer) moveSoon();
  }

  function receive(message: Incoming, from: WebSocket) {
    if (from !== socket || over) return;
    for (const id of message.toolCallCancellation?.ids ?? []) cancelled.add(id);
    for (const call of message.toolCall?.functionCalls ?? []) void pass(call, from);
    if (message.goAway) {
      wantsMove = true;
      moveSoon();
    }
    const c = message.serverContent;
    if (!c) return;
    if (c.interrupted) {
      sound.speaker.stop();
      events.onInterrupted();
    }
    if (c.inputTranscription?.text) {
      late += c.inputTranscription.text;
      if (Date.now() - handedAt > WORDS_LATE || !plain(last).includes(plain(late))) {
        heard += late;
        late = "";
        events.onHeard(heard.trim());
      }
    }
    if (c.outputTranscription?.text) {
      saying += c.outputTranscription.text;
      events.onSaying(saying.trim());
    }
    for (const part of c.modelTurn?.parts ?? [])
      if (part.inlineData?.data) sound.speaker.play(part.inlineData.data);
    if (c.turnComplete) {
      saying = "";
      clearTimeout(forgotten);
      if (heard.trim())
        forgotten = setTimeout(() => {
          if (over || !heard.trim()) return;
          void hand(heard.trim()).then(say);
        }, FORGOTTEN);
    }
  }

  /** Opens a line. Resolves once it is ready to hear. */
  const dial = (pass: Pass) =>
    new Promise<WebSocket | null>((resolve) => {
      const ws = connect(`${pass.url}?access_token=${encodeURIComponent(pass.token)}`);
      ws.binaryType = "arraybuffer";
      const late = setTimeout(() => done(null), OPENS_WITHIN);
      const done = (line: WebSocket | null) => {
        clearTimeout(late);
        ws.onclose = ws.onerror = null;
        if (!line) ws.close();
        resolve(line);
      };
      ws.onopen = () => ws.send(JSON.stringify({ setup: { model: `models/${pass.model}` } }));
      ws.onerror = () => done(null);
      ws.onclose = () => done(null);
      ws.onmessage = ({ data }: { data: unknown }) => {
        const message = read(data);
        if (message.setupComplete) return done(ws);
        receive(message, ws);
      };
    });
  function use(line: WebSocket) {
    const old = socket;
    socket = line;
    line.onclose = line.onerror = () => {
      if (line === socket && !over) void move(true);
    };
    if (old) {
      old.onclose = old.onerror = null;
      old.close();
    }
    if (line.readyState !== 1) return void move(true); // it ended while nobody was looking
    for (const data of kept.splice(0)) piece(data);
  }

  /** The other side ends a line after a while. The next one is open before that is noticed. */
  function moveSoon() {
    if (wantsMove && !playing && !answering && !heard.trim()) void move(false);
  }
  async function move(broken: boolean) {
    if (moving || over) return;
    moving = true;
    wantsMove = false;
    if (broken) {
      socket = null;
      events.onReconnecting(true);
    }
    for (const wait of TRIES) {
      let line: WebSocket | null;
      try {
        line = await dial(await openPass(mode));
      } catch {
        line = null;
      }
      if (over) return line?.close();
      if (line) {
        use(line);
        moving = false;
        if (broken) events.onReconnecting(false);
        return;
      }
      await new Promise((r) => setTimeout(r, wait));
      if (over) return;
    }
    moving = false;
    if (socket?.readyState === 1) return; // the old line still works
    close();
    events.onFailed(LOST);
  }

  /** Softer at once, then the other side says whether it really was somebody. */
  function level(value: number) {
    events.onLevel(value);
    if (!playing) return;
    loud = value > OVER_HER ? loud + 1 : 0;
    if (loud !== IN_A_ROW) return;
    sound.speaker.duck(true);
    clearTimeout(ducked);
    ducked = setTimeout(() => sound.speaker.duck(false), LET_GO);
  }

  function close() {
    over = true;
    clearTimeout(ducked);
    clearTimeout(forgotten);
    mic?.stop();
    sound.speaker.stop();
    if (socket) {
      socket.onclose = socket.onerror = null;
      socket.close();
    }
    socket = null;
  }

  const run: EngineRun = {
    say,
    hush: () => {
      sound.speaker.stop();
      events.onInterrupted();
    },
    settle: () => {
      if (!heard.trim()) return Promise.resolve();
      send({ realtimeInput: { audioStreamEnd: true } });
      return new Promise((done) => {
        const late = setTimeout(() => {
          void hand(heard.trim());
          handedOver?.();
        }, LAST_WORDS);
        handedOver = () => {
          clearTimeout(late);
          handedOver = null;
          done();
        };
      });
    },
    mute: (on) => {
      muted = on;
      mic?.mute(on);
      if (on) send({ realtimeInput: { audioStreamEnd: true } });
    },
    setMode: (next) => {
      mode = next;
      wantsMove = true; // how long a pause may be is fixed when a line opens
      moveSoon();
    },
    stop: close,
  };

  return {
    run,
    begin: async (pass: Pass) => {
      sound.speaker.onPlaying((on) => {
        if (over) return;
        playing = on;
        loud = 0;
        if (on) sound.speaker.duck(false);
        events.onSpeaking(on);
        if (!on) moveSoon();
      });
      // Both at once: the first words may come before the line is open, and they are kept.
      const listening = sound.listen((data) => {
        if (muted || over) return;
        if (piece(data)) return;
        kept.push(data);
        if (kept.length > KEPT_PIECES) kept = kept.slice(-KEPT_PIECES);
      }, level);
      const dialling = dial(pass);
      const ears = await listening.catch((error: unknown) => error as Error);
      if (ears instanceof Error) {
        over = true;
        void dialling.then((line) => line?.close());
        if (ears instanceof NoMicrophone) throw ears;
        return false;
      }
      mic = ears;
      const line = await dialling;
      if (!line) {
        close();
        return false;
      }
      use(line);
      return true;
    },
  };
}

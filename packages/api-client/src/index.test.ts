import { describe, expect, it, vi } from "vitest";
import {
  ApiError,
  addDays,
  ago,
  clock,
  createApi,
  createCalls,
  dayKey,
  duration,
  fromLocal,
  isoWeekday,
  newId,
  pickVoice,
  sendLink,
  speakable,
  todayKey,
  unwrap,
  when,
} from "./index";

const TZ = "Asia/Dhaka";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("time", () => {
  it("shows the user's own day and clock", () => {
    expect(dayKey("2027-01-11T19:30:00Z", TZ)).toBe("2027-01-12");
    expect(clock("2027-01-11T19:30:00Z", TZ)).toBe("1:30 AM");
    expect(clock("2027-01-11T18:00:00Z", TZ)).toBe("12:00 AM");
  });
  it("keeps late nights in the day before", () => {
    expect(todayKey(new Date("2027-01-11T19:30:00Z"), TZ)).toBe("2027-01-11");
    expect(todayKey(new Date("2027-01-11T22:30:00Z"), TZ)).toBe("2027-01-12");
  });
  it("turns wall-clock time into UTC, also around a clock change", () => {
    expect(fromLocal("2027-01-12", "10:00", TZ)).toBe("2027-01-12T04:00:00.000Z");
    expect(fromLocal("2027-03-14", "09:00", "America/New_York")).toBe("2027-03-14T13:00:00.000Z");
    expect(fromLocal("2027-03-13", "09:00", "America/New_York")).toBe("2027-03-13T14:00:00.000Z");
    expect(fromLocal("2027-11-07", "12:00", "America/New_York")).toBe("2027-11-07T17:00:00.000Z");
  });
  it("counts across month ends and leap days", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(isoWeekday("2027-01-11")).toBe(1);
    expect(isoWeekday("2027-01-17")).toBe(7);
  });
  it("speaks plainly", () => {
    const now = new Date("2027-01-11T03:00:00Z");
    expect(when("2027-01-12T12:00:00Z", TZ, now)).toBe("Tomorrow, 6:00 PM");
    expect(when("2027-01-13T17:59:00Z", TZ, now)).toBe("Wednesday");
    expect(duration(45)).toBe("45 min");
    expect(duration(150)).toBe("2 h 30 min");
    expect(ago("2027-01-11T02:00:00Z", now)).toBe("1 h ago");
  });
});

describe("client", () => {
  it("sends the token and returns the data", async () => {
    const fetch = vi.fn(async (r: Request) => json({ seen: r.headers.get("authorization") }));
    const api = createApi({ baseUrl: "http://api.test/", getToken: async () => "abc", fetch });
    expect(await unwrap(api.GET("/v1/today"))).toEqual({ seen: "Bearer abc" });
    expect(fetch.mock.calls[0]![0].url).toBe("http://api.test/v1/today");
  });
  it("throws the server's own words", async () => {
    const fetch = async () => json({ error: { code: "conflict", message: "Already done." } }, 409);
    const api = createApi({ baseUrl: "http://api.test", getToken: async () => null, fetch });
    await expect(unwrap(api.GET("/v1/today"))).rejects.toMatchObject({
      code: "conflict",
      message: "Already done.",
      status: 409,
    });
  });
  it("tells offline apart from refused, and reports an ended session", async () => {
    const onSignedOut = vi.fn();
    const down = createApi({
      baseUrl: "http://api.test",
      getToken: async () => "t",
      fetch: async () => {
        throw new TypeError("x");
      },
    });
    const error = await unwrap(down.GET("/v1/today")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).offline).toBe(true);
    const out = createApi({
      baseUrl: "http://api.test",
      getToken: async () => "t",
      onSignedOut,
      fetch: async () => json({}, 401),
    });
    await expect(unwrap(out.GET("/v1/today"))).rejects.toThrow();
    expect(onSignedOut).toHaveBeenCalledOnce();
  });
  it("makes real version 4 ids", () => {
    expect(newId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("links and voices", () => {
  const body = "Hi Rafi & team, 50% done?";
  it("opens the right app with the text filled in", () => {
    expect(
      sendLink({ channel: "email", subject: "A & B", body, contact: { email: "r@example.com" } }),
    ).toBe(
      "mailto:r%40example.com?subject=A%20%26%20B&body=Hi%20Rafi%20%26%20team%2C%2050%25%20done%3F",
    );
    expect(
      sendLink({
        channel: "whatsapp",
        subject: null,
        body: "Hi",
        contact: { phone: "+880 17-00" },
      }),
    ).toBe("https://wa.me/8801700?text=Hi");
    expect(sendLink({ channel: "other", subject: null, body: "Hi", contact: {} })).toBeNull();
  });
  it("prefers the user's voice, then a likely match, then anything in the language", () => {
    const voices = [
      { id: "1", name: "Microsoft David", lang: "en-US" },
      { id: "2", name: "Microsoft Zira", lang: "en-US" },
      { id: "3", name: "Someone", lang: "bn-IN" },
    ];
    expect(pickVoice(voices, "en-US")?.id).toBe("2");
    expect(pickVoice(voices, "en-US", "1")?.id).toBe("1");
    expect(pickVoice(voices, "bn-BD")?.id).toBe("3");
    expect(pickVoice([], "en-US")).toBeNull();
  });
  it("says her name right", () => {
    expect(speakable("**ALITA** found https://x.test/a")).toBe("Aleeta found a link");
  });
});

describe("calls", () => {
  const seen: Request[] = [];
  const calls = createCalls(
    createApi({
      baseUrl: "https://api.test",
      getToken: async () => "t",
      fetch: async (request) => {
        seen.push(request);
        return Response.json({ id: "1" });
      },
    }),
  );

  it("addresses every kind of life item by its own id name", async () => {
    await calls.updateLife("responsibilities", "r1", { status: "paused" });
    await calls.archiveLife("people", "p1");
    expect(seen.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      "PATCH /v1/responsibilities/r1",
      "DELETE /v1/people/p1",
    ]);
  });

  it("gives creates a key, and keeps the one an outbox already chose", async () => {
    await calls.createTask({ title: "Milk" }, "chosen-before");
    expect(seen.at(-1)!.headers.get("idempotency-key")).toBe("chosen-before");
    await calls.createLife("goals", { title: "German" });
    expect(seen.at(-1)!.headers.get("idempotency-key")).toHaveLength(36);
  });

  it("sends a recording as a form", async () => {
    await calls.transcribe(new Blob(["x"], { type: "audio/webm" }), "en-US");
    expect(seen.at(-1)!.headers.get("content-type")).toContain("multipart/form-data");
  });
});

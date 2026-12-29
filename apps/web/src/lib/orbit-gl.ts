import { orbitShader } from "@alita/tokens";

export type OrbitState =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "speaking"
  | "permission"
  | "reconnecting"
  | "muted"
  | "off";

/** Radians a second: outer ring, inner ring, marks. Then the light that runs round, and the glow. */
const PACE: Record<OrbitState, [number, number, number, number, number]> = {
  idle: [0, 0.5, 0.12, 0, 1],
  listening: [0.5, 1.9, 0.5, 0, 1.25],
  thinking: [0.9, 2.6, 0.9, 1, 1.1],
  working: [1.6, 3.4, 1.4, 1, 1.25],
  speaking: [0.25, 1.1, 0.3, 0, 1.15],
  permission: [0, 0.35, 0.1, 0, 1.4],
  reconnecting: [0, 0.6, 0.2, 1, 0.35],
  muted: [0, 0, 0, 0, 0.2],
  off: [0, 0, 0, 0, 0.12],
};
/** What the light in the middle is made of. Cyan is attention, amber waits for a yes. */
const CORE: Partial<Record<OrbitState, string>> = {
  off: "--steel-mid",
  muted: "--steel-mid",
  reconnecting: "--steel-light",
  permission: "--warning",
};
/** At rest it lies the way it does in the logo. */
const REST = 0.5;
/** An orbit nobody is using settles down. It moves when something happens, not all day. */
const SETTLES = 4500;

const VERTEX = "attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }";
const FRAGMENT = `precision highp float;
uniform float uSize;
${orbitShader}
void main() { gl_FragColor = orbit(gl_FragCoord.xy / uSize * 2.0 - 1.0); }`;

function build(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "at");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return program;
}

const rgb = (value: string): [number, number, number] => {
  const hex = value.trim();
  if (hex.startsWith("#"))
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
  return ((hex.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map(Number) as number[]).map(
    (n) => n / 255,
  ) as [number, number, number];
};

/** Without a graphics chip the processor would draw this, and everything else would wait for it. */
function slow(gl: WebGLRenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

/** Draws into a canvas until told to stop. Null when this browser can't. */
export function startOrbit(canvas: HTMLCanvasElement, still: boolean) {
  const gl = canvas.getContext("webgl", {
    premultipliedAlpha: true,
    antialias: false,
    // The page is photographed when light and dark change places. Without this it's missing there.
    preserveDrawingBuffer: true,
  });
  const program = gl && !slow(gl) && build(gl);
  if (!gl || !program) return null;
  const at = (name: string) => gl.getUniformLocation(program, name);
  const place = {
    size: at("uSize"),
    pixel: at("uPixel"),
    turn: at("uTurn"),
    lean: at("uLean"),
    level: at("uLevel"),
    chase: at("uChase"),
    glow: at("uGlow"),
    core: at("uCore"),
    dark: at("uDark"),
    light: at("uLight"),
  };
  let state: OrbitState = "idle";
  let level = 0;
  let lean: [number, number] = [0, 0];
  let frame = 0;
  let before = 0;
  let awake = 0;
  let visible = true;
  const shown = {
    pace: [...PACE.idle],
    turn: [REST, 0.7, 0],
    lean: [0, 0],
    level: 0,
    core: null as number[] | null,
    dark: [0, 0, 0],
    light: [0, 0, 0],
  };

  const draw = (now: number) => {
    frame = 0;
    const step = Math.min((now - before) / 1000, 0.05);
    before = now;
    const near = (from: number, to: number, speed: number) =>
      from + (to - from) * (still ? 1 : 1 - Math.exp(-speed * step));
    const resting = state === "off" || state === "muted" || (state === "idle" && now > awake);
    const goal = resting && state === "idle" ? [0, 0, 0, 0, 1] : PACE[state];
    shown.pace = shown.pace.map((v, i) => near(v, goal[i]!, 3));
    if (!still) {
      shown.turn[0]! += shown.pace[0]! * step;
      shown.turn[1]! += shown.pace[1]! * step;
      shown.turn[2]! += shown.pace[2]! * step;
    }
    // The outer ring finds its way back to the logo by the shorter side.
    if (state === "idle" || state === "off") {
      const lap = Math.PI;
      const home = REST + Math.round((shown.turn[0]! - REST) / lap) * lap;
      shown.turn[0] = near(shown.turn[0]!, home, 2.2);
    }
    shown.lean = shown.lean.map((v, i) => near(v, lean[i]!, 6));
    const pulse = state === "speaking" && !still ? 0.35 + 0.35 * Math.sin(now / 160) : level;
    shown.level = near(shown.level, pulse, 14);

    const style = getComputedStyle(canvas);
    const core = rgb(style.getPropertyValue(CORE[state] ?? "--accent"));
    shown.core = shown.core ? shown.core.map((v, i) => near(v, core[i]!, 5)) : core;
    const light = document.documentElement;
    const day = getComputedStyle(light).colorScheme === "light";
    const size = canvas.width;
    gl.viewport(0, 0, size, size);
    gl.uniform1f(place.size, size);
    gl.uniform1f(place.pixel, 2 / size);
    gl.uniform3f(place.turn, shown.turn[0]!, shown.turn[1]!, shown.turn[2]!);
    gl.uniform2f(place.lean, shown.lean[0]!, shown.lean[1]!);
    gl.uniform1f(place.level, shown.level);
    gl.uniform1f(place.chase, shown.pace[3]!);
    gl.uniform1f(place.glow, shown.pace[4]! * (day ? 0.45 : 1));
    gl.uniform3f(place.core, shown.core[0]!, shown.core[1]!, shown.core[2]!);
    if (day) {
      gl.uniform3f(place.dark, 0.2, 0.22, 0.26);
      gl.uniform3f(place.light, 0.8, 0.83, 0.87);
    } else {
      gl.uniform3f(place.dark, 0.09, 0.1, 0.12);
      gl.uniform3f(place.light, 0.86, 0.88, 0.92);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const busy =
      !resting ||
      Math.abs(shown.pace[1]!) > 0.01 ||
      Math.abs(shown.lean[0]! - lean[0]) + Math.abs(shown.lean[1]! - lean[1]) > 0.004 ||
      shown.core.some((v, i) => Math.abs(v - core[i]!) > 0.004);
    if (busy && !still) ask();
  };
  const ask = () => {
    if (!frame && visible) frame = requestAnimationFrame(draw);
  };
  const wake = (ms = SETTLES) => {
    awake = Math.max(awake, performance.now() + ms);
    before = performance.now();
    ask();
  };

  const size = () => {
    // A small one is drawn larger and shrunk, or its thin rings turn to stairs.
    const least = canvas.clientWidth < 100 ? 2.5 : 1.5;
    const dense = Math.max(least, Math.min(window.devicePixelRatio || 1, 2.5));
    const wide = Math.round(canvas.clientWidth * dense);
    if (wide && canvas.width !== wide) canvas.width = canvas.height = wide;
    wake(0);
  };
  const resized = new ResizeObserver(size);
  resized.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    if (visible) wake(0);
  });
  seen.observe(canvas);
  // Light and dark: the steel and the core change colour.
  const themed = new MutationObserver(() => wake(900));
  themed.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  size();
  wake();

  return {
    set(to: OrbitState, voice: number) {
      const changed = to !== state;
      state = to;
      level = voice;
      wake(changed ? SETTLES : 0);
    },
    lean(x: number, y: number) {
      lean = [x, y];
      wake(0);
    },
    wake,
    stop() {
      cancelAnimationFrame(frame);
      resized.disconnect();
      seen.disconnect();
      themed.disconnect();
      // Browsers allow a handful of these. Give it back, once nobody can see it any more.
      setTimeout(() => {
        if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
      }, 1000);
    },
  };
}
export type OrbitDrawing = NonNullable<ReturnType<typeof startOrbit>>;

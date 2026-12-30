// Fetches what "Hey ALITA" needs on the phone: a small open speech model and the library that runs it.
// Both are Apache 2.0, from github.com/k2-fsa/sherpa-onnx. Pinned, and checked before use.
// `pnpm apk` runs this. It does nothing when the files are there.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const module = join(root, "apps", "mobile", "modules", "alita-voice", "android");
const cache = join(root, ".cache", "wake-word");
const FROM = "https://github.com/k2-fsa/sherpa-onnx/releases/download";
const MODEL = "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01";
const PART = "epoch-12-avg-2-chunk-16-left-64";
const ABIS = ["arm64-v8a", "armeabi-v7a", "x86_64"];

const library = {
  url: `${FROM}/v2.0.4/sherpa-onnx-static-link-onnxruntime-2.0.4.aar`,
  sha256: "0a8a733aeec4da28f0a22375606ee1c7d8b9c7125babd707a9a0d4e3a3975087",
  as: "library.aar",
  unpack: ["jar", "xf"],
  files: [
    ["classes.jar", "libs/sherpa-onnx.jar"],
    ...ABIS.map((abi) => [
      `jni/${abi}/libsherpa-onnx-jni.so`,
      `src/main/jniLibs/${abi}/libsherpa-onnx-jni.so`,
    ]),
  ],
};
const model = {
  url: `${FROM}/kws-models/${MODEL}.tar.bz2`,
  sha256: "f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a",
  as: "model.tar.bz2",
  unpack: ["tar", "xjf"],
  files: [
    [`${MODEL}/encoder-${PART}.int8.onnx`, "src/main/assets/wake/encoder.onnx"],
    [`${MODEL}/decoder-${PART}.onnx`, "src/main/assets/wake/decoder.onnx"],
    [`${MODEL}/joiner-${PART}.int8.onnx`, "src/main/assets/wake/joiner.onnx"],
    [`${MODEL}/tokens.txt`, "src/main/assets/wake/tokens.txt"],
  ],
};

const sum = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const java = process.env.JAVA_HOME && join(process.env.JAVA_HOME, "bin", "jar");

for (const { url, sha256, as, unpack, files } of [library, model]) {
  if (files.every(([, to]) => existsSync(join(module, to)))) continue;
  const room = join(cache, as.split(".")[0]);
  mkdirSync(room, { recursive: true });
  const archive = join(room, as);
  if (!existsSync(archive) || sum(archive) !== sha256) {
    console.log(`Fetching ${url}`);
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
    writeFileSync(archive, Buffer.from(await answer.arrayBuffer()));
    if (sum(archive) !== sha256) throw new Error(`${as} is not the file it should be`);
  }
  const [tool, how] = unpack;
  // A name without a folder: some versions of tar take "C:" for another computer.
  const { status } = spawnSync(tool === "jar" && java ? java : tool, [how, as], {
    cwd: room,
    stdio: "inherit",
  });
  if (status !== 0) throw new Error(`${tool} could not unpack ${as}`);
  for (const [from, to] of files) {
    mkdirSync(join(module, to, ".."), { recursive: true });
    copyFileSync(join(room, from), join(module, to));
  }
}
console.log("Wake word: ready");

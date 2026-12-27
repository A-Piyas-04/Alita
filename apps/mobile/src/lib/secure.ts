import * as SecureStore from "expo-secure-store";

// Android's keystore is only dependable for values up to about 2 KB, and a session is larger.
const PIECE = 1800;
const nameOf = (key: string, turn: number, i: number) => `${key}.${turn}.${i}`;

/** "turn:count" says which set of pieces is whole. */
async function head(key: string): Promise<[turn: number, count: number] | null> {
  const [turn, count] = ((await SecureStore.getItemAsync(key)) ?? "").split(":").map(Number);
  return Number.isInteger(turn) && Number.isInteger(count) ? [turn!, count!] : null;
}
const drop = (key: string, turn: number, count: number) =>
  Promise.all(
    Array.from({ length: count }, (_, i) => SecureStore.deleteItemAsync(nameOf(key, turn, i))),
  );

/** The session, in the phone's keystore. A write cut short leaves the previous one in place. */
export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const at = await head(key);
    if (!at) return null;
    const pieces = await Promise.all(
      Array.from({ length: at[1] }, (_, i) => SecureStore.getItemAsync(nameOf(key, at[0], i))),
    );
    return pieces.includes(null) ? null : pieces.join("");
  },
  async setItem(key: string, value: string): Promise<void> {
    const was = await head(key);
    const turn = ((was?.[0] ?? 0) + 1) % 1000;
    // By code point, so no character is ever split between two pieces.
    const letters = [...value];
    const pieces: string[] = [];
    let piece = "";
    for (const letter of letters) {
      if (piece.length + letter.length > PIECE) {
        pieces.push(piece);
        piece = "";
      }
      piece += letter;
    }
    pieces.push(piece);
    await Promise.all(pieces.map((p, i) => SecureStore.setItemAsync(nameOf(key, turn, i), p)));
    await SecureStore.setItemAsync(key, `${turn}:${pieces.length}`);
    if (was) await drop(key, ...was);
  },
  async removeItem(key: string): Promise<void> {
    const was = await head(key);
    await SecureStore.deleteItemAsync(key);
    if (was) await drop(key, ...was);
  },
};

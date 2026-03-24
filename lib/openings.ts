// Lightweight opening matcher based on SAN prefixes.
const OPENING_BOOK: Array<{ sequence: string; name: string }> = [
  { sequence: "e4 e5 Nf3 Nc6 Bb5", name: "Espagnole (Ruy Lopez)" },
  { sequence: "e4 e5 Nf3 Nc6 Bc4", name: "Italienne" },
  { sequence: "e4 c5", name: "Sicilienne" },
  { sequence: "e4 e6", name: "Francaise" },
  { sequence: "e4 c6", name: "Caro-Kann" },
  { sequence: "d4 d5 c4", name: "Gambit Dame" },
  { sequence: "d4 Nf6 c4 g6 Nc3 Bg7", name: "Defense Est-Indienne" },
  { sequence: "d4 Nf6 c4 e6 Nc3 Bb4", name: "Nimzo-Indienne" },
  { sequence: "Nf3 d5 g3", name: "Ouverture Reti" },
  { sequence: "c4", name: "Ouverture anglaise" }
];

export function detectOpening(movesSan: string[]): string | null {
  if (!movesSan.length) {
    return null;
  }

  const normalizedMoves = movesSan.map((move) => move.replace(/[+#?!]/g, ""));
  const line = normalizedMoves.join(" ");

  const found = OPENING_BOOK.find((entry) => line.startsWith(entry.sequence));
  return found ? found.name : "Ouverture non repertoriee";
}

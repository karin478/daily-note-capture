// ＋ in the header: a new mind map, canvas or Excalidraw drawing for the note on screen, named in a small box,
// embedded where you are, then opened in Obsidian.

const LABELS = { mindmap: '🧠 思维导图', canvas: '🎨 Canvas', excalidraw: '✏️ Excalidraw' };

// What the vault has plugins for (from the index); Canvas is part of Obsidian, so it is always there.
export const mapKinds = (index) =>
  Object.keys(LABELS).filter((kind) => kind === 'canvas' || index?.mapKinds?.includes(kind))
    .map((kind) => ({ kind, label: LABELS[kind] }));

// What the name box sends: the name typed, or '' to take the default it showed.
export const newMapRequest = ({ kind, date }, typed) => ({ action: 'newMap', kind, date, name: typed.trim() });

// `![[target]]` on its own line at the cursor: right there on an empty line, else below the cursor's line.
export function insertEmbed(state, target) {
  const line = state.doc.lineAt(state.selection.main.head);
  const empty = !line.text.trim();
  const from = empty ? line.from : line.to;
  const insert = (empty ? '' : '\n') + `![[${target}]]`;
  return { changes: { from, to: empty ? line.to : from, insert }, selection: { anchor: from + insert.length },
           scrollIntoView: true };
}

// A key the 中文 input method is still using (WebKit reports the one that ends composing as keyCode 229).
export const imeKey = (e) => e.isComposing || e.keyCode === 229;

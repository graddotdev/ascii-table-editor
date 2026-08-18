#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot, useKeyboard, useRenderer } from "@opentui/react";
import { useMemo, useReducer } from "react";

const GAP = 3;
const SIDE = 3;
const BG = "#11110f";
const BORDER = "#31312b";
const ACCENT = "#2c8bf3";
const FG = "#b5b3aa";
const SELECTED_BG = "#31312b";
const SELECTED_FG = "#ffffff";
const KEY_BG = "#2a2a26";
const KEY_FG = "#d8d6cc";

type Align = "left" | "center" | "right";
type Format = "plain" | "ansi" | "html";
type Mode = "nav" | "edit" | "export";
type Hint = { keys: string; label: string };

const ALIGNS: Align[] = ["left", "center", "right"];
const nextAlign = (a: Align) => ALIGNS[(ALIGNS.indexOf(a) + 1) % 3]!;

const EXPORTS: { id: Format; label: string }[] = [
  { id: "plain", label: "Copy as Plain Text" },
  { id: "ansi", label: "Copy as ANSI Text" },
  { id: "html", label: "Copy as HTML" },
];

// --- state ---

type State = {
  mode: Mode;
  title: string;
  titleAlign: Align;
  headers: string[];
  rows: string[][];
  footer: string[];
  minWidths: number[];
  alignments: Align[];
  /** -1 = title, 0 = header, 1..n = data, n+1 = footer */
  selectedRow: number;
  selectedCol: number;
  editValue: string;
  showHeader: boolean;
  showFooter: boolean;
  exportIndex: number;
};

const init: State = {
  mode: "nav",
  title: "WHAT THE RESEARCH COST",
  titleAlign: "left",
  headers: ["Agent", "Tokens", "Tool calls", "Time"],
  rows: [
    ["Inks and paper", "115,207", "120", "16m"],
    ["Overprint and drift", "", "164", "16m"],
    ["Naming the patterns", "186,716", "112", "18m"],
  ],
  footer: ["Total", "616,082", "396", "~50m"],
  minWidths: [1, 1, 1, 1],
  alignments: ["left", "left", "left", "left"],
  selectedRow: 0,
  selectedCol: 0,
  editValue: "",
  showHeader: true,
  showFooter: false,
  exportIndex: 0,
};

type Ev =
  | { type: "nav"; dir: "up" | "down" | "left" | "right" }
  | { type: "widen" }
  | { type: "narrow" }
  | { type: "editStart" }
  | { type: "editUpdate"; value: string }
  | { type: "editCommit" }
  | { type: "editCancel" }
  | { type: "insertRow" }
  | { type: "delRow" }
  | { type: "insertCol" }
  | { type: "delCol" }
  | { type: "toggleAlign" }
  | { type: "toggleHeader" }
  | { type: "toggleFooter" }
  | { type: "exportOpen" }
  | { type: "exportClose" };

const insert = <T,>(xs: T[], i: number, x: T) => [...xs.slice(0, i), x, ...xs.slice(i)];
const remove = <T,>(xs: T[], i: number) => xs.filter((_, j) => j !== i);
const replace = <T,>(xs: T[], i: number, x: T) => xs.map((v, j) => (j === i ? x : v));

const footerIndex = (s: State) => s.rows.length + 1;

function visible(s: State, row: number) {
  if (row === -1) return true;
  if (row === 0) return s.showHeader;
  if (row === footerIndex(s)) return s.showFooter;
  return row >= 1 && row <= s.rows.length;
}

function cellAt(s: State, row: number, col: number) {
  if (row === -1) return s.title;
  if (row === 0) return s.headers[col] ?? "";
  if (row === footerIndex(s)) return s.footer[col] ?? "";
  return s.rows[row - 1]?.[col] ?? "";
}

function setCell(s: State, value: string): Partial<State> {
  const { selectedRow: row, selectedCol: col } = s;
  if (row === -1) return { title: value };
  if (row === 0) return { headers: replace(s.headers, col, value) };
  if (row === footerIndex(s)) return { footer: replace(s.footer, col, value) };
  return { rows: replace(s.rows, row - 1, replace(s.rows[row - 1] ?? [], col, value)) };
}

function colWidths(s: State, editing = false) {
  return s.headers.map((_, i) => {
    let w = s.minWidths[i] ?? 0;
    if (s.showHeader) w = Math.max(w, (s.headers[i] ?? "").length);
    for (const row of s.rows) w = Math.max(w, (row[i] ?? "").length);
    if (s.showFooter) w = Math.max(w, (s.footer[i] ?? "").length);
    if (editing && s.selectedRow !== -1 && s.selectedCol === i) {
      w = Math.max(w, s.editValue.length);
    }
    return w;
  });
}

function colAlign(s: State, col: number): Align {
  return s.alignments[col] ?? (col === 0 ? "left" : "right");
}

function reduce(s: State, ev: Ev): State {
  const lastCol = s.headers.length - 1;
  const lastRow = footerIndex(s);

  switch (ev.type) {
    case "nav": {
      if (s.mode === "export") {
        const d = ev.dir === "up" ? -1 : ev.dir === "down" ? 1 : 0;
        if (!d) return s;
        return { ...s, exportIndex: (s.exportIndex + d + EXPORTS.length) % EXPORTS.length };
      }
      if (ev.dir === "left") return { ...s, selectedCol: Math.max(0, s.selectedCol - 1) };
      if (ev.dir === "right") return { ...s, selectedCol: Math.min(lastCol, s.selectedCol + 1) };
      const step = ev.dir === "up" ? -1 : 1;
      let r = s.selectedRow + step;
      while (r >= -1 && r <= lastRow && !visible(s, r)) r += step;
      return { ...s, selectedRow: Math.min(lastRow, Math.max(-1, r)) };
    }

    case "widen":
    case "narrow": {
      const col = s.selectedCol;
      if (col < 0 || col > lastCol) return s;
      const w = colWidths(s)[col] ?? 1;
      const mins = s.headers.map((_, i) => s.minWidths[i] ?? 1);
      mins[col] =
        ev.type === "widen"
          ? Math.max(s.minWidths[col] ?? 0, w) + 1
          : Math.max(1, (s.minWidths[col] ?? w) - 1);
      return { ...s, minWidths: mins };
    }

    case "editStart":
      return { ...s, mode: "edit", editValue: cellAt(s, s.selectedRow, s.selectedCol) };

    case "editUpdate":
      return { ...s, editValue: ev.value };

    case "editCommit":
      return { ...s, ...setCell(s, s.editValue), editValue: "", mode: "nav" };

    case "editCancel":
      return { ...s, editValue: "", mode: "nav" };

    case "insertRow": {
      const i = s.selectedRow <= 0 ? 0 : Math.min(s.selectedRow, s.rows.length);
      return {
        ...s,
        rows: insert(
          s.rows,
          i,
          s.headers.map(() => ""),
        ),
        selectedRow: i + 1,
      };
    }

    case "delRow": {
      if (s.selectedRow < 1 || s.selectedRow > s.rows.length || s.rows.length <= 1) return s;
      const rows = remove(s.rows, s.selectedRow - 1);
      return { ...s, rows, selectedRow: Math.max(1, Math.min(s.selectedRow - 1, rows.length)) };
    }

    case "insertCol": {
      const i = Math.max(0, Math.min(s.selectedCol, lastCol)) + 1;
      return {
        ...s,
        headers: insert(s.headers, i, "Col"),
        rows: s.rows.map((r) => insert(r, i, "")),
        footer: insert(s.footer, i, ""),
        minWidths: insert(s.minWidths, i, 8),
        alignments: insert(s.alignments, i, "right"),
        selectedCol: i,
      };
    }

    case "delCol": {
      if (s.headers.length <= 1) return s;
      const i = Math.max(0, Math.min(s.selectedCol, lastCol));
      return {
        ...s,
        headers: remove(s.headers, i),
        rows: s.rows.map((r) => remove(r, i)),
        footer: remove(s.footer, i),
        minWidths: remove(s.minWidths, i),
        alignments: remove(s.alignments, i),
        selectedCol: Math.max(0, i - 1),
      };
    }

    case "toggleAlign":
      return s.selectedRow === -1
        ? { ...s, titleAlign: nextAlign(s.titleAlign) }
        : {
            ...s,
            alignments: replace(
              s.alignments,
              s.selectedCol,
              nextAlign(s.alignments[s.selectedCol] ?? "left"),
            ),
          };

    case "toggleHeader": {
      const showHeader = !s.showHeader;
      const selectedRow =
        !showHeader && s.selectedRow === 0 ? (s.rows.length ? 1 : -1) : s.selectedRow;
      return { ...s, showHeader, selectedRow };
    }

    case "toggleFooter": {
      const showFooter = !s.showFooter;
      const onFooter = s.selectedRow === lastRow;
      const selectedRow =
        !showFooter && onFooter
          ? s.rows.length
            ? s.rows.length
            : s.showHeader
              ? 0
              : -1
          : s.selectedRow;
      return { ...s, showFooter, selectedRow };
    }

    case "exportOpen":
      return { ...s, mode: "export", exportIndex: 0 };

    case "exportClose":
      return { ...s, mode: "nav" };
  }
}

// --- layout / export ---

function padSides(len: number, width: number, align: Align) {
  const n = Math.max(0, width - len);
  if (align === "right") return { left: n, right: 0 };
  if (align === "center") {
    const left = Math.floor(n / 2);
    return { left, right: n - left };
  }
  return { left: 0, right: n };
}

function pad(str: string, width: number, align: Align) {
  const s = (str ?? "").slice(0, width);
  const { left, right } = padSides(s.length, width, align);
  return " ".repeat(left) + s + " ".repeat(right);
}

function dashed(len: number) {
  return Array.from({ length: len }, (_, i) => (i % 2 ? " " : "-")).join("");
}

function titleLayout(inner: number, title: string, align: Align) {
  const block = ` [ ${title} ] `;
  const w = Math.min(block.length, inner);
  const rem = Math.max(0, inner - w);
  const left = align === "left" ? 0 : align === "right" ? rem : Math.floor(rem / 2);
  return { block, w, left, right: rem - left };
}

function tableSize(s: State, editing: boolean) {
  const ws = colWidths(s, editing);
  const inner = ws.reduce((a, b) => a + b, 0) + GAP * Math.max(0, ws.length - 1) + SIDE * 2;
  return { ws, inner, outer: inner + 2 };
}

function escapeHtml(str: string) {
  const map: Record<string, string> = {
    "&": "\u0026amp;",
    "<": "\u0026lt;",
    ">": "\u0026gt;",
    '"': "\u0026quot;",
    "'": "\u0026#039;",
  };
  return str.replace(/[&<>"']/g, (ch) => map[ch]!);
}

function paint(format: Format, hex: string, rgb: string, text: string) {
  if (format === "plain") return text;
  if (format === "ansi") return `\x1b[38;2;${rgb}m${text}\x1b[0m`;
  return `<span style="color: ${hex};">${escapeHtml(text)}</span>`;
}

function buildExport(s: State, format: Format) {
  const { ws, inner } = tableSize(s, false);
  const t = titleLayout(inner, s.title, s.titleAlign);
  const border = (x: string) => paint(format, "#31312b", "49;49;43", x);
  const title = (x: string) => paint(format, "#2c8bf3", "44;139;243", x);
  const body = (x: string) => paint(format, "#b5b3aa", "181;179;170", x);
  const gap = " ".repeat(GAP);
  const side = " ".repeat(SIDE);

  const row = (values: string[]) =>
    `${border("|" + side)}${values.map((v, i) => body(pad(v, ws[i]!, colAlign(s, i)))).join(gap)}${border(side + "|")}`;

  const lines = [
    `${border("+" + dashed(t.left))}${title(t.block.slice(0, t.w))}${border(dashed(t.right) + "+")}`,
    `${border("|" + " ".repeat(inner) + "|")}`,
  ];
  if (s.showHeader) lines.push(row(s.headers), `${border("|" + dashed(inner) + "|")}`);
  for (const r of s.rows) lines.push(row(r));
  if (s.showFooter) lines.push(`${border("|" + dashed(inner) + "|")}`, row(s.footer));
  lines.push(`${border("|" + " ".repeat(inner) + "|")}`, `${border("+" + dashed(inner) + "+")}`);

  if (format !== "html") return lines.join("\n");
  return `<pre style="display: inline-block; margin: 0; padding: 1em; line-height: 1.25; white-space: normal; font-family: monospace; color: #b5b3aa; background-color: #11110f;">\n${lines
    .map((line) => `  <div style="white-space: pre;">${line}</div>`)
    .join("\n")}\n</pre>`;
}

function copyToClipboard(text: string) {
  try {
    process.stdout.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  } catch {}
}

// --- chrome ---

function Kbd({ children }: { children: string }) {
  const w = Math.max(3, children.length);
  return (
    <box backgroundColor={KEY_BG} height={1} width={w}>
      <text content={pad(children, w, "center")} fg={KEY_FG} />
    </box>
  );
}

function HintRow({ keys, label }: Hint) {
  return (
    <box flexDirection="row" height={1} gap={1}>
      <Kbd>{keys}</Kbd>
      <text content={label} fg={FG} />
    </box>
  );
}

function ShortcutBar({ cols }: { cols: { top: Hint; bottom?: Hint }[] }) {
  return (
    <box flexDirection="row" height={2} gap={2}>
      {cols.map((col, i) => (
        <box key={i} flexDirection="column" height={2}>
          <HintRow {...col.top} />
          {col.bottom ? <HintRow {...col.bottom} /> : <box height={1} />}
        </box>
      ))}
    </box>
  );
}

const EDIT_HINTS = [{ top: { keys: "⏎", label: "Save" }, bottom: { keys: "⎋", label: "Cancel" } }];
const EXPORT_HINTS = [
  { top: { keys: "↑", label: "Up" }, bottom: { keys: "↓", label: "Down" } },
  { top: { keys: "⏎", label: "Copy" }, bottom: { keys: "⎋", label: "Close" } },
];

function isEnter(key: { name?: string; sequence?: string }) {
  const n = (key.name ?? "").toLowerCase();
  return n === "return" || n === "enter" || key.sequence === "\r" || key.sequence === "\n";
}

function EditInput({
  value,
  width,
  onInput,
  onSubmit,
}: {
  value: string;
  width: number;
  onInput: (v: string) => void;
  onSubmit: () => void;
}) {
  return (
    <input
      width={width}
      value={value}
      focused
      scrollMargin={0}
      backgroundColor={ACCENT}
      focusedBackgroundColor="transparent"
      textColor={SELECTED_FG}
      focusedTextColor={SELECTED_FG}
      marginRight={-3}
      onInput={onInput}
      onSubmit={onSubmit}
    />
  );
}

function Cell({
  width,
  align,
  value,
  selected,
  editing,
  editValue,
  onInput,
  onSubmit,
}: {
  width: number;
  align: Align;
  value: string;
  selected: boolean;
  editing: boolean;
  editValue: string;
  onInput: (v: string) => void;
  onSubmit: () => void;
}) {
  if (!editing && !selected) {
    return (
      <box width={width} height={1}>
        <text content={pad(value, width, align)} fg={FG} />
      </box>
    );
  }

  const text = editing ? editValue : value;
  const { left, right } = padSides(text.length, width, align);

  return (
    <box
      width={width}
      height={1}
      flexDirection="row"
      backgroundColor={editing ? ACCENT : SELECTED_BG}
    >
      {left > 0 ? <text content={" ".repeat(left)} /> : null}
      {editing ? (
        <EditInput
          value={text}
          width={Math.max(1, text.length + 1) + 2}
          onInput={onInput}
          onSubmit={onSubmit}
        />
      ) : (
        <box>
          <text content={value} fg={SELECTED_FG} />
        </box>
      )}
      {right > 0 ? <text content={" ".repeat(right)} /> : null}
    </box>
  );
}

function TitleBar({
  inner,
  outer,
  title,
  align,
  selected,
  editing,
  editValue,
  onInput,
  onSubmit,
}: {
  inner: number;
  outer: number;
  title: string;
  align: Align;
  selected?: boolean;
  editing?: boolean;
  editValue?: string;
  onInput?: (v: string) => void;
  onSubmit?: () => void;
}) {
  const shown = editing ? (editValue ?? "") : title;
  const t = titleLayout(inner, shown, align);

  return (
    <box flexDirection="row" width={outer} height={1}>
      <text content={"+" + dashed(t.left)} fg={BORDER} />
      {editing ? (
        <box
          width={t.w}
          height={1}
          backgroundColor={ACCENT}
          flexDirection="row"
          alignItems="center"
        >
          <text content=" [ " fg={SELECTED_FG} />
          <EditInput
            value={editValue ?? ""}
            width={Math.max(1, (editValue ?? "").length + 1) + 2}
            onInput={onInput ?? (() => {})}
            onSubmit={onSubmit ?? (() => {})}
          />
          <text content=" ] " fg={SELECTED_FG} />
        </box>
      ) : (
        <box width={t.w} height={1} backgroundColor={selected ? SELECTED_BG : undefined}>
          <text content={t.block.slice(0, t.w)} fg={selected ? SELECTED_FG : ACCENT} />
        </box>
      )}
      <text content={dashed(t.right) + "+"} fg={BORDER} />
    </box>
  );
}

function FrameLine({ inner, kind }: { inner: number; kind: "empty" | "sep" | "bottom" }) {
  if (kind === "bottom") return <text content={"+" + dashed(inner) + "+"} fg={BORDER} />;
  return (
    <text content={"|" + (kind === "sep" ? dashed(inner) : " ".repeat(inner)) + "|"} fg={BORDER} />
  );
}

function App() {
  const renderer = useRenderer();
  const [s, dispatch] = useReducer(reduce, init);
  const editing = s.mode === "edit";
  const exporting = s.mode === "export";
  const { ws, inner, outer } = useMemo(() => tableSize(s, editing), [s, editing]);

  const navHints = useMemo(
    () => [
      { top: { keys: "⌃I", label: "Ins Row" }, bottom: { keys: "⌃D", label: "Del Row" } },
      { top: { keys: "⌃⇧I", label: "Ins Col" }, bottom: { keys: "⌃⇧D", label: "Del Col" } },
      { top: { keys: "⇧→", label: "Widen  Col" }, bottom: { keys: "⇧←", label: "Narrow Col" } },
      {
        top: { keys: "⌃H", label: s.showHeader ? "Hide Header" : "Show Header" },
        bottom: { keys: "⌃F", label: s.showFooter ? "Hide Footer" : "Show Footer" },
      },
      { top: { keys: "⌃A", label: "Align Text" }, bottom: { keys: "⏎", label: "Edit  Text" } },
      { top: { keys: "⌃E", label: "Export" }, bottom: { keys: "⌃X", label: "Quit" } },
    ],
    [s.showHeader, s.showFooter],
  );

  useKeyboard((key) => {
    const name = (key.name ?? "").toLowerCase();

    if (exporting) {
      if (name === "escape") return dispatch({ type: "exportClose" });
      if (name === "up") return dispatch({ type: "nav", dir: "up" });
      if (name === "down") return dispatch({ type: "nav", dir: "down" });
      if (isEnter(key)) {
        copyToClipboard(buildExport(s, EXPORTS[s.exportIndex]?.id ?? "plain"));
        dispatch({ type: "exportClose" });
      }
      return;
    }

    if (editing) {
      if (name === "escape") dispatch({ type: "editCancel" });
      return;
    }

    if (key.shift && name === "right") return dispatch({ type: "widen" });
    if (key.shift && name === "left") return dispatch({ type: "narrow" });
    if (name === "up" || name === "down" || name === "left" || name === "right") {
      return dispatch({ type: "nav", dir: name });
    }
    if (isEnter(key)) return dispatch({ type: "editStart" });
    if (!key.ctrl) return;

    if (name === "a" && !key.shift) return dispatch({ type: "toggleAlign" });
    if (name === "i") return dispatch({ type: key.shift ? "insertCol" : "insertRow" });
    if (name === "d") return dispatch({ type: key.shift ? "delCol" : "delRow" });
    if (name === "h") return dispatch({ type: "toggleHeader" });
    if (name === "f") return dispatch({ type: "toggleFooter" });
    if (name === "e") return dispatch({ type: "exportOpen" });
    if (name === "x") {
      renderer?.destroy();
      process.exit(0);
    }
  });

  const onInput = (value: string) => dispatch({ type: "editUpdate", value });
  const onSubmit = () => dispatch({ type: "editCommit" });

  const renderRow = (rowIndex: number, values: string[]) => (
    <box key={rowIndex} flexDirection="row" width={outer} height={1}>
      <text content={"|" + " ".repeat(SIDE)} fg={BORDER} />
      <box flexDirection="row" gap={GAP}>
        {values.map((val, col) => (
          <Cell
            key={col}
            width={ws[col]!}
            align={colAlign(s, col)}
            value={val}
            selected={s.mode === "nav" && s.selectedRow === rowIndex && s.selectedCol === col}
            editing={editing && s.selectedRow === rowIndex && s.selectedCol === col}
            editValue={s.editValue}
            onInput={onInput}
            onSubmit={onSubmit}
          />
        ))}
      </box>
      <text content={" ".repeat(SIDE) + "|"} fg={BORDER} />
    </box>
  );

  const dialogInner = 24 + SIDE * 2;
  const dialogOuter = dialogInner + 2;

  return (
    <box width="100%" height="100%" flexDirection="column">
      <box flexGrow={1} width="100%" justifyContent="center" alignItems="center">
        {exporting ? (
          <box flexDirection="column" width={dialogOuter}>
            <TitleBar
              inner={dialogInner}
              outer={dialogOuter}
              title="EXPORT OPTIONS"
              align="center"
            />
            <FrameLine inner={dialogInner} kind="empty" />
            {EXPORTS.map((opt, i) => {
              const sel = s.exportIndex === i;
              return (
                <box key={opt.id} flexDirection="row" width={dialogOuter} height={1}>
                  <text content={"|" + " ".repeat(SIDE)} fg={BORDER} />
                  <box width={24} height={1} backgroundColor={sel ? SELECTED_BG : undefined}>
                    <text content={pad(opt.label, 24, "left")} fg={sel ? SELECTED_FG : FG} />
                  </box>
                  <text content={" ".repeat(SIDE) + "|"} fg={BORDER} />
                </box>
              );
            })}
            <FrameLine inner={dialogInner} kind="empty" />
            <FrameLine inner={dialogInner} kind="bottom" />
          </box>
        ) : (
          <box flexDirection="column" width={outer}>
            <TitleBar
              inner={inner}
              outer={outer}
              title={s.title}
              align={s.titleAlign}
              selected={s.mode === "nav" && s.selectedRow === -1}
              editing={editing && s.selectedRow === -1}
              editValue={s.editValue}
              onInput={onInput}
              onSubmit={onSubmit}
            />
            <FrameLine inner={inner} kind="empty" />
            {s.showHeader ? renderRow(0, s.headers) : null}
            {s.showHeader ? <FrameLine inner={inner} kind="sep" /> : null}
            {s.rows.map((row, i) => renderRow(i + 1, row))}
            {s.showFooter ? <FrameLine inner={inner} kind="sep" /> : null}
            {s.showFooter ? renderRow(footerIndex(s), s.footer) : null}
            <FrameLine inner={inner} kind="empty" />
            <FrameLine inner={inner} kind="bottom" />
          </box>
        )}
      </box>

      <box
        width="100%"
        height={2}
        flexDirection="row"
        justifyContent="space-between"
        paddingLeft={1}
        paddingRight={1}
      >
        <ShortcutBar cols={editing ? EDIT_HINTS : exporting ? EXPORT_HINTS : navHints} />
        <box flexDirection="column">
          <text content={`ROW: ${s.selectedRow === -1 ? "-" : s.selectedRow}`} fg={FG} />
          <text content={`COL: ${s.selectedRow === -1 ? "-" : s.selectedCol + 1}`} fg={FG} />
        </box>
      </box>
    </box>
  );
}

const renderer = await createCliRenderer({
  exitOnCtrlC: false,
  targetFps: 30,
  screenMode: "alternate-screen",
  backgroundColor: BG,
});

createRoot(renderer).render(<App />);

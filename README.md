# ascii-table-editor

A terminal ASCII table editor. Edit cells, rows, and columns with the keyboard, then copy the table as plain text, ANSI, or HTML.

Requires [Bun](https://bun.sh) 1.2 or later.

## Install

```bash
bun add -g ascii-table-editor
ascii-table-editor
```

Or run without installing:

```bash
bunx ascii-table-editor
```

From a clone of this repo:

```bash
bun install
bun start
```

## Shortcuts

| Keys | Action |
| --- | --- |
| Arrow keys | Move selection |
| Enter | Edit the selected cell |
| Escape | Cancel edit / close export |
| Ctrl+I | Insert row |
| Ctrl+D | Delete row |
| Ctrl+Shift+I | Insert column |
| Ctrl+Shift+D | Delete column |
| Shift+Right | Widen column |
| Shift+Left | Narrow column |
| Ctrl+H | Toggle header |
| Ctrl+F | Toggle footer |
| Ctrl+A | Cycle alignment |
| Ctrl+E | Export (plain / ANSI / HTML) |
| Ctrl+X | Quit |

## License

[MIT](LICENSE)

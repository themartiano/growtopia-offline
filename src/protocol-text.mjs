export function textFields(text) {
  const fields = {};
  for (const rawLine of text.split("\n")) {
    // Some client actions prefix continuation fields (notably chat `text`) with
    // a delimiter, producing `|text|...` instead of `text|...`.
    const line = rawLine.startsWith("|") ? rawLine.slice(1) : rawLine;
    const separator = line.indexOf("|");
    if (separator > 0) {
      fields[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  return fields;
}

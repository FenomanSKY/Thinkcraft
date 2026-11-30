// [Diubah oleh Codex - 2026-11-29] Render Markdown ringan sebagai node React.
const inline = (text: string) =>
  text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith("`")
      ? <code key={i}>{part.slice(1, -1)}</code>
      : <strong key={i}>{inline(part.slice(2, -2))}</strong>;
  });

const listItem = /^\s*(?:(\d{1,8})\.|[-*])\s+(.+)$/;

export function AssistantMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    const line = lines[i++]!;
    const match = listItem.exec(line);
    if (match) {
      const ordered = match[1] !== undefined;
      const items = [<li key={start}>{inline(match[2]!)}</li>];
      while (i < lines.length) {
        const next = listItem.exec(lines[i]!);
        if (!next || (next[1] !== undefined) !== ordered) break;
        items.push(<li key={i++}>{inline(next[2]!)}</li>);
      }
      blocks.push(ordered
        ? <ol key={start} start={Number(match[1])}>{items}</ol>
        : <ul key={start}>{items}</ul>);
    } else if (line.trim()) {
      const paragraph = [line];
      while (i < lines.length && lines[i]!.trim() && !listItem.test(lines[i]!)) paragraph.push(lines[i++]!);
      blocks.push(<p key={start}>{inline(paragraph.join("\n"))}</p>);
    }
  }
  return <div className="reply">{blocks}</div>;
}

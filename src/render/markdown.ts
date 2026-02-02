import type { Renderer } from "marked";
import { marked } from "marked";
import TerminalRenderer from "marked-terminal";

const renderer = new TerminalRenderer() as unknown as Renderer;

marked.setOptions({
  renderer,
});

export function renderMarkdown(md: string) {
  console.log(marked(md));
}

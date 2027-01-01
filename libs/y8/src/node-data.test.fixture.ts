/** @hime5 y8.test.node-data.visit */
export type Visit = readonly [key: string, data: unknown];

/** @hime5 y8.test.node-data.every-node */
export const EVERY_NODE = `# *e* **s** ~~d~~

Setext
===

> q

\`\`\`ts title
x
\`\`\`

    y

<div>

- [x] t

0. z

| h |
| - |
| c |

\`c\` <b>
b  
$m$ $$d$$[^n]

---

$$
x
$$

[^n]: N

[i](a.md "T")[r][Ref][Ref][][Ref]<https://e.x><a@e.x>![p](p.png)

[Ref]: b.md "R"
`;

/** @hime5 y8.test.node-data.every-visit */
export const EVERY_VISIT: readonly Visit[] = [
  ["document", {}],
  ["heading", { level: 1, setext: false }],
  ["emphasis", {}],
  ["text", { text: "e" }],
  ["text", { text: " " }],
  ["strong", {}],
  ["text", { text: "s" }],
  ["text", { text: " " }],
  ["strikethrough", {}],
  ["text", { text: "d" }],
  ["heading", { level: 1, setext: true }],
  ["text", { text: "Setext" }],
  ["blockQuote", {}],
  ["paragraph", {}],
  ["text", { text: "q" }],
  ["codeBlock", { fenced: true, info: "ts title" }],
  ["text", { text: "x\n" }],
  ["codeBlock", { fenced: false, info: "" }],
  ["text", { text: "y\n" }],
  ["htmlBlock", {}],
  ["html", {}],
  ["list", { ordered: false }],
  ["listItem", {}],
  ["taskListMarker", { checked: true }],
  ["text", { text: "t" }],
  ["list", { ordered: true, start: 0 }],
  ["listItem", {}],
  ["text", { text: "z" }],
  ["table", {}],
  ["tableHead", {}],
  ["tableCell", {}],
  ["text", { text: "h" }],
  ["tableRow", {}],
  ["tableCell", {}],
  ["text", { text: "c" }],
  ["paragraph", {}],
  ["code", { text: "c" }],
  ["text", { text: " " }],
  ["inlineHtml", {}],
  ["softBreak", {}],
  ["text", { text: "b" }],
  ["hardBreak", {}],
  ["math", { display: false }],
  ["text", { text: " " }],
  ["math", { display: true }],
  ["footnoteReference", { label: "n" }],
  ["thematicBreak", {}],
  ["mathBlock", {}],
  ["footnoteDefinition", { label: "n" }],
  ["paragraph", {}],
  ["text", { text: "N" }],
  ["paragraph", {}],
  ["link", { link: "inline", destination: "a.md", title: "T", label: "" }],
  ["text", { text: "i" }],
  ["link", { link: "reference", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { text: "r" }],
  ["link", { link: "collapsed", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { text: "Ref" }],
  ["link", { link: "shortcut", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { text: "Ref" }],
  ["link", { link: "autolink", destination: "https://e.x", title: "", label: "" }],
  ["text", { text: "https://e.x" }],
  ["link", { link: "email", destination: "a@e.x", title: "", label: "" }],
  ["text", { text: "a@e.x" }],
  ["image", { link: "inline", destination: "p.png", title: "", label: "" }],
  ["text", { text: "p" }],
];

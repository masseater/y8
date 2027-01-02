/** @hime5 y8.test.node-data.visit */
export type Visit = readonly [key: string, data: unknown];

/** @hime5 y8.test.node-data.every-node */
export const EVERY_NODE = `---
a: 1
---

# *e* **s** ~~d~~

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
  ["document", { frontMatter: "a: 1" }],
  ["heading", { level: 1, setext: false }],
  ["emphasis", {}],
  ["text", { value: "e" }],
  ["text", { value: " " }],
  ["strong", {}],
  ["text", { value: "s" }],
  ["text", { value: " " }],
  ["strikethrough", {}],
  ["text", { value: "d" }],
  ["heading", { level: 1, setext: true }],
  ["text", { value: "Setext" }],
  ["blockQuote", {}],
  ["paragraph", {}],
  ["text", { value: "q" }],
  ["codeBlock", { fenced: true, info: "ts title" }],
  ["text", { value: "x\n" }],
  ["codeBlock", { fenced: false, info: "" }],
  ["text", { value: "y\n" }],
  ["htmlBlock", {}],
  ["html", {}],
  ["list", { ordered: false }],
  ["listItem", {}],
  ["taskListMarker", { checked: true }],
  ["text", { value: "t" }],
  ["list", { ordered: true, start: 0 }],
  ["listItem", {}],
  ["text", { value: "z" }],
  ["table", {}],
  ["tableHead", {}],
  ["tableCell", {}],
  ["text", { value: "h" }],
  ["tableRow", {}],
  ["tableCell", {}],
  ["text", { value: "c" }],
  ["paragraph", {}],
  ["code", { value: "c" }],
  ["text", { value: " " }],
  ["inlineHtml", {}],
  ["softBreak", {}],
  ["text", { value: "b" }],
  ["hardBreak", {}],
  ["math", { display: false }],
  ["text", { value: " " }],
  ["math", { display: true }],
  ["footnoteReference", { label: "n" }],
  ["thematicBreak", {}],
  ["mathBlock", {}],
  ["footnoteDefinition", { label: "n" }],
  ["paragraph", {}],
  ["text", { value: "N" }],
  ["paragraph", {}],
  ["link", { link: "inline", destination: "a.md", title: "T", label: "" }],
  ["text", { value: "i" }],
  ["link", { link: "reference", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { value: "r" }],
  ["link", { link: "collapsed", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { value: "Ref" }],
  ["link", { link: "shortcut", destination: "b.md", title: "R", label: "Ref" }],
  ["text", { value: "Ref" }],
  ["link", { link: "autolink", destination: "https://e.x", title: "", label: "" }],
  ["text", { value: "https://e.x" }],
  ["link", { link: "email", destination: "a@e.x", title: "", label: "" }],
  ["text", { value: "a@e.x" }],
  ["image", { link: "inline", destination: "p.png", title: "", label: "" }],
  ["text", { value: "p" }],
];

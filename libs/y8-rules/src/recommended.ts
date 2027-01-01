import { documents } from "#/documents/index.ts";
import { markdownStyle, markdownlint } from "#/markdownlint/index.ts";
import { readme } from "#/readme/index.ts";

import type { Y8Settings } from "./y8-types.ts";

type DocumentsOptions = Parameters<typeof documents>[0];

export const recommended = (options: DocumentsOptions = {}): Y8Settings => ({
  extends: [markdownlint(), markdownStyle(), documents(options), readme()],
});

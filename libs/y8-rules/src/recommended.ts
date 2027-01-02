import { documents } from "#/documents/index.ts";
import { markdownStyle, markdownlint } from "#/markdownlint/index.ts";
import { readme } from "#/readme/index.ts";

import type { Y8Settings } from "./y8-settings.ts";

export const recommended = (): Y8Settings => ({
  extends: [markdownlint(), markdownStyle(), documents(), readme()],
});

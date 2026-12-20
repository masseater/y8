import { Array as Arr, Option, pipe } from "effect";

/** @hime5 y8.grouped-under.next */
const NEXT = 1;

/** @hime5 y8.grouped-under.grouped */
export interface Grouped<Head, Item> {
  readonly head: Head;
  readonly items: readonly Item[];
}

export const groupedUnder =
  <Item, Head>(asHead: (item: Item) => Option.Option<Head>) =>
  (closes: (head: Head, item: Item) => boolean) =>
  (items: readonly Item[]): readonly Grouped<Head, Item>[] =>
    pipe(
      items,
      Arr.flatMap((item, index) =>
        pipe(
          asHead(item),
          Option.map((head): Grouped<Head, Item> => ({
            head,
            items: pipe(
              items,
              Arr.drop(index + NEXT),
              Arr.takeWhile((next) => !closes(head, next)),
            ),
          })),
          Option.toArray,
        ),
      ),
    );

/**
 * Marks a name before it goes into a translated text, so `BoldNames` can find
 * it there wherever the language puts it. The marks are Unicode's own for a
 * piece of text that stands by itself, and do not show.
 */
export const markName = (name: string) => `⁨${name}⁩`

/** A text with the names marked by `markName` in bold. */
export function BoldNames({ text }: { text: string }) {
  // Splitting on a group puts what it matched, the names, at every other place.
  return text.split(/⁨(.*?)⁩/).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="font-bold">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

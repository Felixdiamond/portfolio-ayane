import styles from "./Type.module.css";

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/**
 * A heading that arrives letter by letter, squeezed and then let go. The
 * plain text is there for screen readers and search; the letters are for show.
 *
 * Nothing here ever changes the layout. Every letter owns its final place
 * from the start and only its transform moves, so lines cannot re-wrap.
 */
export function Letters({ children, after = 0 }: { children: string; after?: number }) {
  const total = children.replaceAll(" ", "").length;
  // Short words should not snap and long ones should not drag, so they share out about the same time
  const spread = Math.min(560, 150 + total * 17);
  let i = 0;
  return (
    <>
      <span className="sr">{children}</span>
      <span aria-hidden className={styles.letters}>
        {children.split(" ").map((word, w) => {
          const start = after + (i / Math.max(1, total)) * spread;
          return (
            <span key={w}>
              {w > 0 && " "}
              <span className={styles.word} style={{ "--at": `${Math.round(start)}ms` } as Vars}>
                {Array.from(word).map((ch, c) => (
                  <span key={c} className={styles.cell}>
                    <span style={{ "--at": `${Math.round(after + (i++ / Math.max(1, total)) * spread)}ms` } as Vars}>{ch}</span>
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
}

/** Running text, word by word. Still ordinary text to anything that reads it. */
export function Words({ children, after = 260 }: { children: string; after?: number }) {
  const words = children.split(" ");
  const step = Math.min(16, 420 / words.length);
  const one = (w: string, i: number) => (
    <span className={styles.run} style={{ "--at": `${Math.round(after + i * step)}ms` } as Vars}>
      {w}
    </span>
  );
  // The last two words stay together, so no paragraph ends on a word by itself
  const tail = words.length > 3 ? words.length - 2 : words.length;
  return (
    <>
      {words.slice(0, tail).map((w, i) => (
        <span key={i}>
          {i > 0 && " "}
          {one(w, i)}
        </span>
      ))}
      {tail < words.length && (
        <>
          {" "}
          <span className={styles.together}>
            {one(words[tail], tail)} {one(words[tail + 1], tail + 1)}
          </span>
        </>
      )}
    </>
  );
}

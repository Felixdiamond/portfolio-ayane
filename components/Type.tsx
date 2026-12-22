import styles from "./Type.module.css";

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

/**
 * A heading that arrives letter by letter, squeezed and then let go. The
 * plain text is there for screen readers and search; the letters are for show.
 */
export function Letters({ children, from = 0 }: { children: string; from?: number }) {
  let i = from;
  return (
    <>
      <span className="sr">{children}</span>
      <span aria-hidden className={styles.letters}>
        {children.split(" ").map((word, w) => (
          <span key={w}>
            {w > 0 && " "}
            <span className={styles.word}>
              {Array.from(word).map((ch, c) => (
                <span key={c} className={styles.cell}>
                  <span style={at(i++)}>{ch}</span>
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </>
  );
}

/** Running text, word by word. Still ordinary text to anything that reads it. */
export function Words({ children, from = 0 }: { children: string; from?: number }) {
  return children.split(" ").map((w, i) => (
    <span key={i}>
      {i > 0 && " "}
      <span className={styles.run} style={at(from + i)}>
        {w}
      </span>
    </span>
  ));
}

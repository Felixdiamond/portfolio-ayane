import { DEPTHS, STATEMENT } from "@/data";
import Beat from "./Beat";
import { Letters, Words } from "./Type";
import styles from "./Stack.module.css";

/** The console comes apart, and each layer explains itself. */
export default function Stack() {
  return (
    <section id="stack" aria-label="What I do">
      <Beat stop="break" length={1.3} />
      <Beat stop="apart" length={2}>
        <h2 className={styles.statement}>
          {STATEMENT.map((line, i) => (
            <span key={line}>
              <Letters from={i * 13}>{line}</Letters>{" "}
            </span>
          ))}
        </h2>
      </Beat>
      {DEPTHS.map((d) => (
        <Beat key={d.title} stop={d.stop} length={1.5}>
          <h3 className={styles.title}>
            <Letters>{d.title}</Letters>
          </h3>
          <p className={styles.lede}>
            <Words>{d.text}</Words>
          </p>
          <p className={styles.tools}>
            <Words from={14}>{d.tools.join(", ")}</Words>
          </p>
        </Beat>
      ))}
    </section>
  );
}

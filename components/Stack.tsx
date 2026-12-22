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
          {STATEMENT.map((thought, t) => (
            <span key={thought[0]} className={styles.thought}>
              {thought.map((line, l) => (
                <span key={line} className={styles.line}>
                  {/* Each thought waits for the one before it to land */}
                  <Letters after={[0, 560, 900, 1420][t] + l * 190}>{line}</Letters>{" "}
                </span>
              ))}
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
            <Words after={460}>{d.tools.join(", ")}</Words>
          </p>
        </Beat>
      ))}
    </section>
  );
}

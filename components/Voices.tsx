import { VOICES } from "@/data";
import Beat from "./Beat";
import { Words } from "./Type";
import styles from "./Voices.module.css";

export default function Voices() {
  return (
    <section id="voices" aria-label="What clients say">
      <Beat stop="voices" length={1.8} place="top">
        <ul className={styles.list}>
          {VOICES.map((v, i) => (
            <li key={v.name}>
              <blockquote>
                <Words after={i * 130}>{v.quote}</Words>
              </blockquote>
              <p className={styles.name}>
                <Words after={i * 130 + 420}>{v.name}</Words>
              </p>
              <p className={styles.role}>
                <Words after={i * 130 + 470}>{v.role}</Words>
              </p>
            </li>
          ))}
        </ul>
      </Beat>
    </section>
  );
}

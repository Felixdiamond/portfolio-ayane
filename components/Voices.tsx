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
                <Words from={i * 9}>{v.quote}</Words>
              </blockquote>
              <p className={styles.name}>
                <Words from={i * 9 + 24}>{v.name}</Words>
              </p>
              <p className={styles.role}>
                <Words from={i * 9 + 28}>{v.role}</Words>
              </p>
            </li>
          ))}
        </ul>
      </Beat>
    </section>
  );
}

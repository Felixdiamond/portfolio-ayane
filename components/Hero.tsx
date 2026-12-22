import Play from "./Play";
import styles from "./Hero.module.css";

export default function Hero() {
  return (
    <header className={styles.hero} data-stop="hero">
      <h1 className={styles.name}>
        <span data-word>Felix</span> <span data-word>Dawodu</span>
      </h1>
      <div className={styles.foot}>
        <p className={styles.intro}>
          I build the whole stack, glass to copper. Most weeks that means AI infrastructure. Some weeks it means a
          soldering iron.
        </p>
        <div className={styles.actions}>
          <Play />
          <a className={styles.go} data-btn data-tone="solid" href="#work" data-to="biometrics">
            <span data-label>See the work</span>
          </a>
        </div>
      </div>
    </header>
  );
}

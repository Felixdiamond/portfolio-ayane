import styles from "./Nav.module.css";
import SoundToggle from "./SoundToggle";

const LINKS = [
  { name: "Work", to: "biometrics" },
  { name: "Experience", to: "shell" },
  { name: "Lab", to: "lab" },
  { name: "Contact", to: "metal" },
];

/** Cross-section of the page: the same layers, the same order, one strip. */
const LAYERS = [
  { name: "Glass", to: "hero" },
  { name: "Pixels", to: "biometrics" },
  { name: "Shell", to: "shell" },
  { name: "Copper", to: "lab" },
  { name: "Metal", to: "metal" },
];

export default function Nav() {
  return (
    <>
      <a className={styles.skip} href="#contact" data-to="metal">
        Skip to contact
      </a>
      <nav className={styles.nav} aria-label="Main">
        <a href="#" data-to="hero" className={styles.home}>
          Felix Dawodu
        </a>
        <ul>
          {LINKS.map((l) => (
            <li key={l.name}>
              <a href={`#${l.to}`} data-to={l.to} data-line-link>
                {l.name}
              </a>
            </li>
          ))}
          <li>
            <SoundToggle />
          </li>
        </ul>
      </nav>
      <nav className={styles.core} aria-label="Layers">
        <i className={styles.needle} aria-hidden />
        <ol>
          {LAYERS.map((l) => (
            <li key={l.name} data-layer={l.name.toLowerCase()}>
              <a href={`#${l.to}`} data-to={l.to}>
                <span>{l.name}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </>
  );
}

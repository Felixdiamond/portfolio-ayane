import { PROJECTS } from "@/data";
import Beat from "./Beat";
import { Letters, Words } from "./Type";
import { CopyInstall, Languages, Providers, Wallpapers } from "./WorkControls";
import styles from "./Work.module.css";

const CONTROLS = {
  biometrics: <p className={styles.hint}>Move over the print. Harder contact, fatter ridges.</p>,
  dubber: <Languages />,
  gateway: <Providers />,
  chromaflow: <Wallpapers />,
  phone: <CopyInstall />,
};

/** Five projects, each one performed by the same 8,192 pixels. */
export default function Work() {
  return (
    <section id="work" aria-label="Work">
      <h2 className="sr">Work</h2>
      {PROJECTS.map((p) => (
        <Beat key={p.id} stop={p.id} length={1.7} as="article">
          <h3 className={styles.title}>
            <Letters>{p.title}</Letters>
          </h3>
          <p className={styles.text}>
            <Words>{p.text}</Words>
          </p>
          <p className={styles.tools}>
            <Words after={520}>{p.tools.join(", ")}</Words>
          </p>
          <div className={styles.controls} data-late data-needs-world={p.id === "phone" ? undefined : true}>{CONTROLS[p.id]}</div>
          {p.href ? (
            <p className={styles.link} data-late>
              <a href={p.href} target="_blank" rel="noreferrer" data-line-link>
                View the source<span className="sr"> of {p.title} on GitHub</span>
              </a>
            </p>
          ) : (
            <p className={styles.private} data-late>Private, in production</p>
          )}
        </Beat>
      ))}
    </section>
  );
}

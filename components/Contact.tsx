import { EMAIL, PHONE, SOCIALS } from "@/data";
import { CopyEmail, Seal } from "./ContactControls";
import styles from "./Contact.module.css";

/** The heading is stamped into the copper by the world; without it, it's just ink. */
export default function Contact() {
  return (
    <footer id="contact" className={styles.contact} data-stop="metal">
      <h2 className={styles.heading} data-engrave>
        <span data-line>You’ve</span> <span data-line>reached</span> <br />
        <span data-line>bare metal.</span>
      </h2>
      <div className={styles.body}>
        <p className={styles.text}>
          That&apos;s the whole stack. You just scrolled through it. If your next problem lives on more than one of those
          layers, let&apos;s talk. One layer works too.
        </p>
        <div className={styles.reach}>
          <a className={styles.mail} data-btn data-tone="solid" href={`mailto:${EMAIL}`}>
            <span data-label>{EMAIL}</span>
          </a>
          <CopyEmail />
        </div>
      </div>
      <div className={styles.foot}>
        <p>
          Lagos, Nigeria (UTC+1). Remote, any timezone.
          <br />
          <a href={`tel:${PHONE.replaceAll(" ", "")}`} data-line-link>{PHONE}</a>
        </p>
        <ul>
          {SOCIALS.map((s) => (
            <li key={s.name}>
              <a href={s.href} target="_blank" rel="noreferrer" data-line-link>
                {s.name}
              </a>
            </li>
          ))}
        </ul>
        <Seal />
      </div>
    </footer>
  );
}

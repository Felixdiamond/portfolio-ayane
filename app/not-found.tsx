import Link from "next/link";
import styles from "./not-found.module.css";

export default function NotFound() {
  return (
    <main className={styles.main}>
      <h1>404</h1>
      <p>cd: no such layer in the stack</p>
      <Link href="/">Return to the surface</Link>
    </main>
  );
}

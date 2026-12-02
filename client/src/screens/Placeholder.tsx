import { BackButton } from './BackButton';
import styles from './Page.module.css';

export function Placeholder({ title, body }: { title: string; body: string }) {
  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <BackButton />
        <h1>{title}</h1>
      </div>
      <section className={`panel ${styles.section} ${styles.prose}`}>
        <p>{body}</p>
      </section>
    </div>
  );
}

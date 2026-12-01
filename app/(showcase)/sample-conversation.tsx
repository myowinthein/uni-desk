import styles from './showcase.module.css';

export function SampleConversation() {
  return (
    <figure className={styles.example}>
      <figcaption className={styles.transcriptHeader}>
        <strong>Cedarbridge University (sample)</strong>
        <span className="staff-status" data-mode="ai">AI answering</span>
      </figcaption>
      <div className={styles.transcript}>
        <div className={styles.question}>
          <p>What do I need to apply for the BSc in Computer Science?</p>
        </div>
        <div className={styles.answer}>
          <span>Uni Desk</span>
          <p>Per the sample admissions guide, you apply with your transcript, a personal statement and proof of English proficiency. The next intake is listed on the programs sheet.</p>
          <div className={styles.exampleSources}>
            <span>Admissions guide · Sheet: Programs</span>
            <span>Admissions guide · Sheet: Intakes</span>
          </div>
        </div>
        <div className={styles.question}>
          <p>Can I talk to someone from admissions?</p>
        </div>
        <div className={styles.handoff}>
          <p><strong>Request sent.</strong> A staff member can join this chat. You can return to AI at any time.</p>
        </div>
      </div>
    </figure>
  );
}

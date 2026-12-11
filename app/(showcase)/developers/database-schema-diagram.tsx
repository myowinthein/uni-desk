'use client';

import { ImageViewer } from '../image-viewer';
import styles from '../showcase.module.css';

const alt = 'Uni Desk PostgreSQL diagram. PK means primary key and FK means foreign key. A circle means zero (optional), a bar means one, and a crow’s foot means many.';

export function DatabaseSchemaDiagram() {
  return <ImageViewer label="Entity relationship diagram" fullSize>
    {open => <button type="button" className={styles.walkthroughShot} aria-haspopup="dialog" aria-label="Enlarge database schema diagram"
      onClick={event => open(event.currentTarget, <img src="/database-schema.svg" alt={alt} />)}>
      <img src="/database-schema.svg" alt={alt} loading="lazy" decoding="async" />
    </button>}
  </ImageViewer>;
}

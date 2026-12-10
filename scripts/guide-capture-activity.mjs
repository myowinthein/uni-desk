import { randomUUID } from 'node:crypto';

const chats = [
  {
    student: 0, title: 'Open day registration', mode: 'ended',
    turns: [
      [44, 'When is the next campus open day?', 'The next campus open day is on 14 March.'],
      [42, 'Do I need to reserve a place?', 'Yes, book a place through the open day registration form.'],
    ],
  },
  {
    student: 1, title: 'First-year housing', mode: 'human',
    turns: [
      [39, 'When do housing applications open?', 'The housing guide lists 1 April as the opening date.'],
      [36, 'Can someone help me find an accessible room?', 'I can put you in touch with our housing team.', 'admin', 38],
      [34, 'Is there a number I can call?', 'The team’s phone number is listed on the housing contact page.', 'admin', 24],
    ],
  },
  {
    student: 2, title: 'Scholarship deposit', mode: 'ended',
    turns: [
      [32, 'Can a scholarship cover my deposit?', 'Awards cover different costs. Check the terms of your award.'],
      [31, 'Who should I ask about mine?', 'Student funding can confirm the details of your award.', 'admin', 49],
    ],
  },
  {
    student: 0, title: 'Education placement year', mode: 'ai',
    turns: [
      [27, 'Does the Education course include a placement?', 'The Discover Uni sample lists a placement year as compulsory.'],
      [25, 'Is that included in the four years?', 'Yes, the sample lists four years for the course as a whole.', 'ai', 5],
    ],
  },
  {
    student: 2, title: 'Library services', mode: 'ai',
    turns: [
      [18, 'What time does the library close?', 'The campus services guide lists a weekday closing time of 9 pm.'],
      [16, 'Can I book a study room?', 'Yes, use the library portal to reserve a group study room.'],
      [14, 'Do I need my student card?', 'Bring your student card to check in at the library desk.', 'ai', 4],
    ],
  },
  {
    student: 1, title: 'Application documents', mode: 'requested',
    turns: [
      [12, 'Can I upload my transcript after submitting?', 'The application guide asks for transcripts before review.'],
      [4, 'Could a staff member check whether mine was received?'],
    ],
  },
  {
    student: 2, title: 'Campus tour access', mode: 'human',
    turns: [
      [8, 'Is there a step-free campus tour route?', 'Yes, we can arrange a step-free tour for you.', 'admin', 65],
      [2, 'Can I bring someone with me?', 'Yes, let us know when you choose a time slot.', 'admin', 31],
    ],
  },
];

const extraSources = [
  ['Housing contacts.xlsx', { name: 'Housing', headers: ['Team', 'Service'], rows: [['Housing', 'Accessible room enquiries']] }],
  ['Campus guide.pdf', { name: 'Page 1', headers: ['Text'], rows: [['Library, open days and campus tours']] }],
  ['Student services', { name: 'Student services', headers: ['Text'], rows: [['Contact the funding and admissions teams']],
    website: { url: 'https://campus.example.edu/student-services' } }],
];

export async function seedDashboardActivity(pool, ownerId, featuredChat) {
  const now = Date.now();
  const minute = 60_000;
  const startedAt = now - 48 * minute;
  await pool.query(
    'UPDATE workspace_temporary_session SET created_at = $2, expires_at = $3, max_expires_at = $4 WHERE owner_id = $1',
    [ownerId, new Date(startedAt), new Date(startedAt + 60 * minute), new Date(startedAt + 240 * minute)],
  );
  await pool.query(
    "UPDATE workspace_message SET created_at = $3::timestamptz + CASE WHEN role = 'ai' THEN interval '3 seconds' ELSE interval '0' END WHERE workspace_id = $1 AND conversation_id = $2",
    [ownerId, featuredChat, new Date(now - minute)],
  );

  const students = [null, randomUUID(), randomUUID()];
  await pool.query(
    `INSERT INTO workspace_additional_student (id, workspace_id, slot, name, program)
     VALUES ($1, $3, 2, 'Aisha Patel', 'Computer Science'), ($2, $3, 3, 'Noah Williams', 'Economics')`,
    [students[1], students[2], ownerId],
  );

  for (const { student, title, mode, turns } of chats) {
    const chatId = randomUUID();
    const messages = turns.flatMap(([minutesAgo, question, reply, role = 'ai', seconds = 3]) => {
      const askedAt = now - minutesAgo * minute;
      const guest = { id: randomUUID(), role: 'guest', body: question, created_at: new Date(askedAt) };
      return reply ? [guest, { id: randomUUID(), role, body: reply, created_at: new Date(askedAt + seconds * 1000) }] : [guest];
    });
    await pool.query(
      'INSERT INTO workspace_conversation (id, workspace_id, student_id, title, mode, updated_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [chatId, ownerId, students[student], title, mode, messages.at(-1).created_at],
    );
    await pool.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, created_at)
       SELECT id, $1, $2, role, body, created_at
       FROM jsonb_to_recordset($3) AS message(id uuid, role text, body text, created_at timestamptz)
       ORDER BY created_at`,
      [ownerId, chatId, JSON.stringify(messages)],
    );
  }

  for (const [filename, sheet] of extraSources) {
    await pool.query('INSERT INTO workspace_source (id, workspace_id, filename, sheets, row_count) VALUES ($1, $2, $3, $4, $5)',
      [randomUUID(), ownerId, filename, JSON.stringify([sheet]), sheet.rows.length]);
  }
}

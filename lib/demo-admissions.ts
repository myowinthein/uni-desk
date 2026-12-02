export const DEMO_CAMPUS = 'Cedarbridge University';

export const DEMO_PROGRAMS = {
  computerScience: 'Computer Science',
  businessManagement: 'Business Management',
  design: 'Design',
} as const;

const records = [
  {
    id: 'S1',
    title: `Program guide · ${DEMO_PROGRAMS.computerScience}`,
    excerpt: 'BSc Computer Science takes three years. The next intake in the sample catalog is September 2027. Entry requires a secondary school qualification with mathematics. Applicants submit a transcript and a copy of an identity document.',
  },
  {
    id: 'S2',
    title: `Program guide · ${DEMO_PROGRAMS.businessManagement}`,
    excerpt: 'BA Business Management takes three years. Sample intakes are January and September 2027. Entry requires a secondary school qualification. Applicants submit a transcript and a short statement of interest.',
  },
  {
    id: 'S3',
    title: 'Admissions checklist · Pending results',
    excerpt: 'Applicants with pending results can submit a current transcript for preliminary review. A final transcript is required before enrollment. The sample guide does not list application deadlines, fees, or scholarships.',
  },
  {
    id: 'S4',
    title: `Program guide · ${DEMO_PROGRAMS.design}`,
    excerpt: 'Design takes three years. The next intake in the sample catalog is September 2027. Entry requires a secondary school qualification. Applicants submit a transcript and a portfolio.',
  },
];

export const demoStarterQuestions = [
  `Compare Computer Science and Business Management at ${DEMO_CAMPUS}.`,
  `What should I prepare to apply for Computer Science at ${DEMO_CAMPUS}?`,
  `Can I apply to ${DEMO_CAMPUS} if my results are still pending?`,
];

export function mentionsDemoCampus(message: string) {
  return /\bcedarbridge\b/i.test(message);
}

export function demoAdmissionsPrompt() {
  return `You answer questions about ${DEMO_CAMPUS}, a fictional university in a portfolio demo.
Use only the supplied sample records and distinguish each program’s requirements.
Use outside_sample with no claims if the student asks about a real university in this sample chat.
The records list some intake months. They provide no application deadlines, tuition fees, or scholarships for any Cedarbridge program.
For those missing details, use unavailable or partial and identify the missing detail without asking the student to repeat the university or program.`;
}

export const demoEvidenceNotice = 'These details come from the fictional Cedarbridge University sample.';
export const demoAnswerEvidence = records.map(record => ({ kind: 'sample' as const, ...record }));

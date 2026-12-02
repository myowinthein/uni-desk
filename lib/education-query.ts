const educationTerms = /\b(?:uni(?:versit(?:y|ies))?|colleges?|campus(?:es)?|higher education|degrees?|diplomas?|bachelor(?:'s|s)?|master(?:'s|s)?|mba|phd|postgraduates?|undergraduates?|tuition|scholarships?|intakes?|admissions?|entry requirements?|application deadlines?|personal statements?|student visas?|student housing|study abroad|enrol(?:l)?(?:ment|ing)?|accredit(?:ation|ed)?|computer science|data science|business management)\b/i;
const educationQuestions = /\b(?:study at|study in|what (?:can|should) i study|apply for (?:a|the) (?:course|program(?:me)?)|which (?:courses?|program(?:me)?s?)|(?:courses?|program(?:me)?s?) (?:at|in|does|are offered)|(?:application|student|course|program(?:me)?|semester|tuition) fees?)\b|^fees?\s*[?.!]?$/i;
const details = 'fees?|tuition(?: fees?)?|scholarships?|entry requirements?|application deadlines?|intakes?|(?:course )?duration|contact details?';
const detail = new RegExp(`^(?:(?:and|what about|how about|what (?:is|are)) )?(?:the )?(?:${details})(?: there| for (?:it|that (?:course|program(?:me)?)))?$`, 'i');
const references = [
  /^(?:how much (?:is|does)|how long (?:is|does)|when (?:is|does)|where is|is|does) (?:it|that(?: course| program(?:me)?)?)(?: (?:cost|last|start|open|close|accredited|available))?$/i,
  /^can i (?:still )?apply(?: there)?(?: with (?:pending results|my qualifications))?$/i,
  /^can you (?:look (?:it|that) up|search online)$/i,
  /^(?:what|how) about (?:it|that|(?:that|this|the) (?:course|program(?:me)?|university)|the other one)$/i,
  /^(?:does|do) (?:it|that|they|both) (?:offer scholarships|have (?:an intake|an application deadline))$/i,
];

function isFollowUp(question: string) {
  const text = question.trim().replace(/[?.!]+$/, '').replace(/\s+/g, ' ');
  return detail.test(text) || references.some(pattern => pattern.test(text.replace(/^and /i, '')));
}

export function isEducationQuestion(text: string) {
  const question = text.trim();
  return educationTerms.test(question) || educationQuestions.test(question);
}

export function educationRetrievalQuery(question: string, prior: readonly { role: string; text: string }[]) {
  if (!isFollowUp(question)) return question;
  const anchor = prior.filter(({ role }) => role === 'guest').slice(-4).reverse().find(({ text }) =>
    isEducationQuestion(text) && !isFollowUp(text));
  return anchor ? `${question.trim()}\n${anchor.text.slice(0, 400)}` : question;
}

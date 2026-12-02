export const DISCOVER_UNI_SAMPLE_NAME = 'Discover Uni sample.csv';
export const DISCOVER_UNI_COURSE_COLUMN = 'Discover Uni course page';

export const DISCOVER_UNI_INTERESTS = ['Computer Science', 'Economics', 'Mathematics', 'Psychology'] as const;
export const DISCOVER_UNI_QUESTIONS = [
  'Compare Computer Science at Bath, Bristol, and York.',
  'How long is BSc Economics at the University of Bath?',
  'Which Psychology courses at Bath have a compulsory placement year?',
] as const;

export function isDiscoverUniCourseUrl(value: string) {
  return /^https:\/\/discoveruni\.gov\.uk\/course-details\/\d+\/[\w%~.-]+\/(?:Full-time|Part-time)\/$/.test(value);
}

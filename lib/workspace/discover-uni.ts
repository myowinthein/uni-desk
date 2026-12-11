export const DISCOVER_UNI_SAMPLE_NAME = 'Discover Uni sample.csv';
export const DISCOVER_UNI_COURSE_COLUMN = 'Discover Uni course page';

export const DISCOVER_UNI_INTERESTS = ['Computer Science', 'Economics', 'Mathematics', 'Psychology'] as const;

export function isDiscoverUniCourseUrl(value: string) {
  return /^https:\/\/discoveruni\.gov\.uk\/course-details\/\d+\/[\w%~.-]+\/(?:Full-time|Part-time)\/$/.test(value);
}

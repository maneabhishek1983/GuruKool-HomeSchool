/**
 * The activities a parent can ask tutors to record on each lesson's notes
 * (data sheet). Stored on the student as six lists of names; a parent may
 * add their own names to any list.
 */
export const sensoryActivities = [
  'Visual tracking exercises',
  'Auditory discrimination games',
  'Tactile exploration activities',
  'Olfactory (smell) activities',
  'Gustatory (taste) activities',
  'Proprioceptive activities',
  'Vestibular activities',
  'Sensory integration exercises',
  'Texture exploration',
  'Sound discrimination',
  'Visual scanning exercises',
  'Body awareness activities',
];

export const writingActivities = [
  'Handwriting practice',
  'Letter formation',
  'Word writing',
  'Sentence writing',
  'Paragraph writing',
  'Creative writing',
  'Journal writing',
  'Story writing',
  'Essay writing',
  'Note-taking',
  'Copy work',
  'Dictation exercises',
  'Writing prompts',
  'Grammar exercises',
  'Spelling practice',
];

export const communicationActivities = [
  'Verbal expression',
  'Listening comprehension',
  'Conversation skills',
  'Public speaking',
  'Storytelling',
  'Role-playing',
  'Debate activities',
  'Presentation skills',
  'Question and answer sessions',
  'Vocabulary building',
  'Language games',
  'Sign language (if applicable)',
  'Non-verbal communication',
  'Active listening exercises',
];

export const socialActivities = [
  'Peer interaction',
  'Group activities',
  'Team building exercises',
  'Social skills training',
  'Conflict resolution',
  'Empathy building',
  'Friendship skills',
  'Cooperation activities',
  'Leadership development',
  'Community involvement',
  'Cultural awareness',
  'Social etiquette',
  'Play skills',
  'Social problem solving',
];

export const motorActivities = [
  'Fine motor activities',
  'Gross motor activities',
  'Hand-eye coordination',
  'Balance exercises',
  'Coordination activities',
  'Motor planning',
  'Motor control exercises',
  'Strength building',
  'Endurance activities',
  'Motor skills development',
  'Physical activities',
  'Sports participation',
  'Dance activities',
  'Yoga exercises',
  'Gymnastics',
  'Swimming',
  'Running activities',
  'Jumping exercises',
  'Climbing activities',
  'Throwing and catching',
];

export const academicActivities = [
  'Mathematics exercises',
  'Reading comprehension',
  'Science experiments',
  'History studies',
  'Geography exploration',
  'Art projects',
  'Music activities',
  'Physical education',
  'Computer skills',
  'Research projects',
  'Study skills',
  'Test preparation',
  'Homework assistance',
  'Educational games',
  'Field trips',
];

export const ACTIVITY_GROUPS = [
  {
    field: 'selectedAcademicActivities',
    label: 'Learning',
    options: academicActivities,
  },
  {
    field: 'selectedWritingActivities',
    label: 'Writing',
    options: writingActivities,
  },
  {
    field: 'selectedCommunicationActivities',
    label: 'Talking and listening',
    options: communicationActivities,
  },
  {
    field: 'selectedSocialActivities',
    label: 'Social',
    options: socialActivities,
  },
  {
    field: 'selectedMotorActivities',
    label: 'Movement',
    options: motorActivities,
  },
  {
    field: 'selectedSensoryActivities',
    label: 'Senses',
    options: sensoryActivities,
  },
] as const;

export type ActivityField = (typeof ACTIVITY_GROUPS)[number]['field'];

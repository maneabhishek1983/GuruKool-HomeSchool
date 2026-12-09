/**
 * Shared vocabulary for lesson notes (data sheets). The `value`s are what is
 * stored in data_sheets.activities, so they must not change; labels and
 * colours are display only.
 */

/** Co-operation, from least to most, so it can be drawn as a scale. */
export const COOPERATION_SCALE = [
  {
    value: 'refused',
    label: 'Refused',
    short: 'Refused',
    bg: '#FEE2E2',
    fg: '#991B1B',
    dot: '#DC6B6B',
  },
  {
    value: 'poor',
    label: 'Poor',
    short: 'Poor',
    bg: '#FFEDD5',
    fg: '#9A3412',
    dot: '#E8955A',
  },
  {
    value: 'moderate',
    label: 'Moderate',
    short: 'Some',
    bg: '#FEF3C7',
    fg: '#92400E',
    dot: '#E8B84A',
  },
  {
    value: 'good',
    label: 'Good',
    short: 'Good',
    bg: '#E2EDF7',
    fg: '#1D4A73',
    dot: '#6B9BC8',
  },
  {
    value: 'excellent',
    label: 'Excellent',
    short: 'Great',
    bg: '#DCFCE7',
    fg: '#166534',
    dot: '#3F9E66',
  },
] as const;

export type CooperationValue = (typeof COOPERATION_SCALE)[number]['value'];

export function cooperationOf(value?: string) {
  return COOPERATION_SCALE.find(c => c.value === value);
}

/** How the child seemed. Settled ones first: they are picked most often. */
export const BEHAVIOUR_OPTIONS = [
  { value: 'engaged', label: 'Engaged and focused', tone: 'good' },
  { value: 'settled', label: 'Settled', tone: 'good' },
  { value: 'happy', label: 'Happy', tone: 'good' },
  { value: 'calm', label: 'Calm', tone: 'good' },
  { value: 'excited', label: 'Excited', tone: 'neutral' },
  { value: 'tired', label: 'Tired', tone: 'neutral' },
  { value: 'distracted', label: 'Got distracted', tone: 'watch' },
  { value: 'anxious', label: 'Anxious', tone: 'watch' },
  { value: 'frustrated', label: 'Frustrated', tone: 'watch' },
  { value: 'hyperactive', label: 'Hyperactive', tone: 'watch' },
  { value: 'unresponsive', label: 'Unresponsive', tone: 'watch' },
  { value: 'crying', label: 'Crying', tone: 'watch' },
  { value: 'shouting', label: 'Shouting or loud', tone: 'watch' },
  { value: 'pushing', label: 'Pushing', tone: 'watch' },
] as const;

export function behaviourOf(value?: string) {
  return BEHAVIOUR_OPTIONS.find(b => b.value === value);
}

/** Category key (as stored) → the name parents and tutors see. */
export const CATEGORY_LABELS: Record<string, string> = {
  academic: 'Learning',
  academics: 'Learning',
  writing: 'Writing',
  communication: 'Talking and listening',
  social: 'Social',
  motor: 'Movement',
  sensory: 'Senses',
  socialization: 'Socialising',
  physical_education: 'PE',
  extracurricular: 'Clubs and hobbies',
  community: 'Community',
};

/** Order the groups appear in, most-used first. */
export const CATEGORY_ORDER = [
  'academic',
  'academics',
  'writing',
  'communication',
  'social',
  'motor',
  'sensory',
  'socialization',
  'physical_education',
  'extracurricular',
  'community',
];

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? key.replace(/_/g, ' ');
}

import { CHAOS_EFFECTS, CHAOS_LABEL } from '../../shared/chaos';
import {
  DAILY_MODES,
  DAILY_LABEL,
  parseDailyMode,
} from '../../shared/dailyMode';
import type { DailyMode } from '../../shared/types';
import type { Form, FormField } from '@devvit/web/shared';
import {
  DEFAULT_MATCH_CONFIG,
  DURATION_CHOICES,
  formatClock,
} from '../../shared/matchConfig';
import {
  POST_TYPES,
  POST_TYPE_LABEL,
  parsePostType,
  type PostType,
} from '../../shared/postType';
import {
  CUSTOM_MATCH,
  DAILY,
  FREE_KICK as FK,
  TOURNAMENT,
} from '../../shared/tuning';
import {
  FREE_KICK_CHALLENGE_DEFAULT,
  parseFreeKickChallenge,
  type FreeKickChallengeConfig,
} from '../../shared/freeKickChallenge';
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  FORMATION_NAMES,
  JERSEY_COLORS,
  type MatchConfig,
} from '../../shared/types';

// The moderator's "create a match" form (menu: Create Street Soccer match)
// and turning its answers into a post title, splash text and MatchConfig.

export const CHALLENGE_FORM = 'challengeForm'; // devvit.json "forms" key

// What the form submits: text fields as strings, selects as one-item arrays.
export type ChallengeValues = {
  flairId?: string[];
  chaosEffect?: string[];
  chaosStrength?: number;
  matchType?: string[];
  dailyMode?: string[];
  startGoalsFor?: string[];
  survivalGoals?: string[];
  survivalConceded?: string[];
  title?: string;
  description?: string;
  homeName?: string;
  homeJersey?: string[];
  homeFormation?: string[];
  awayName?: string;
  awayJersey?: string[];
  awayFormation?: string[];
  difficulty?: string[];
  durationSec?: string[];
  startGoalsAgainst?: string[];
  // Free Kick posts: the Challenge settings.
  tournamentMode?: string[];
  fkMode?: string[];
  fkKicker?: string[];
  fkWall?: string[];
  fkLives?: string[];
  fkGoals?: string[];
  fkDistance?: string[];
  fkWallDistance?: string[];
  fkDifficulty?: string[];
};

export type Challenge = {
  matchType: PostType;
  title: string;
  description: string;
  config: MatchConfig;
  freeKick?: FreeKickChallengeConfig; // Free Kick posts only
};

export type PostFlairChoice = { id: string; text: string };

// Recheck submitted IDs against this subreddit's current templates.
export function readPostFlair(
  value: unknown,
  flairs: readonly PostFlairChoice[] | null
): { id?: string; error?: string } {
  if (value === undefined || (Array.isArray(value) && value.length === 0))
    return {};
  if (
    !Array.isArray(value) ||
    value.length !== 1 ||
    typeof value[0] !== 'string'
  )
    return { error: 'Choose a valid post flair' };
  const id = value[0];
  if (id === 'none') return {};
  if (flairs === null)
    return { error: 'Could not verify the post flair. Please try again.' };
  return flairs.some((flair) => flair.id === id)
    ? { id }
    : {
        error: 'That post flair is no longer available. Choose another flair.',
      };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const options = (values: readonly string[], label = capital) =>
  values.map((value) => ({ value, label: label(value) }));

const teamFields = (side: 'home' | 'away'): FormField[] => [
  {
    type: 'string',
    name: `${side}Name`,
    label: 'Team label',
    helpText: `Shown on the scoreboard: up to ${CUSTOM_MATCH.nameMaxLength} letters, digits or spaces`,
    required: true,
  },
  {
    type: 'select',
    name: `${side}Jersey`,
    label: 'Jersey colour',
    options: options(JERSEY_COLORS),
    required: true,
  },
  {
    type: 'select',
    name: `${side}Formation`,
    label: 'Formation (defence-midfield-attack)',
    options: options(FORMATION_NAMES, (f) => f),
    required: true,
  },
];

export const MATCH_TYPE_FORM = 'matchTypeForm';
export const matchTypeForm: Form = {
  title: 'Create a Street Soccer match',
  acceptLabel: 'Continue',
  fields: [
    {
      type: 'select',
      name: 'matchType',
      label: 'Match type',
      required: true,
      defaultValue: ['daily'],
      options: POST_TYPES.map((value) => ({
        value,
        label: POST_TYPE_LABEL[value],
      })),
    },
  ],
};

export const DAILY_MODE_FORM = 'dailyModeForm';
export const dailyModeForm: Form = {
  title: 'Choose a Daily Challenge',
  acceptLabel: 'Continue',
  fields: [
    {
      type: 'select',
      name: 'dailyMode',
      label: 'Daily challenge type',
      required: true,
      defaultValue: ['comeback'],
      options: DAILY_MODES.map((value) => ({
        value,
        label: DAILY_LABEL[value],
      })),
      helpText:
        'Comeback: recover a deficit. Shield: defend your head start. Rampage: rising difficulty. Chaos: one fixed effect with creator-set percentage. Turndown: each goal removes an opposing outfielder. Target: hit wall targets against the clock.',
    },
  ],
};

const FREE_KICK_FORM_LABEL = {
  challenge: 'Challenge',
  infinity: 'Infinity',
  shrink: 'Shrink',
  target: 'Bullseye',
  penalty: 'Penalty',
} as const;
export type FreeKickFormMode = keyof typeof FREE_KICK_FORM_LABEL;
export const parseFreeKickFormMode = (value: unknown) =>
  (['challenge', 'infinity', 'shrink', 'target', 'penalty'] as const).find(
    (mode) => mode === value
  );

export const TOURNAMENT_MODE_FORM = 'tournamentModeForm';
export const tournamentModeForm: Form = {
  title: 'Choose a Tournament mode',
  acceptLabel: 'Continue',
  fields: [
    {
      type: 'select',
      name: 'tournamentMode',
      label: 'Tournament mode',
      required: true,
      defaultValue: ['penalty'],
      options: [
        { value: 'penalty', label: 'Penalty — real players, 7 days' },
      ],
    },
  ],
};

export const FREE_KICK_MODE_FORM = 'freeKickModeForm';
export const freeKickModeForm: Form = {
  title: 'Choose a Free Kick mode',
  acceptLabel: 'Continue',
  fields: [
    {
      type: 'select',
      name: 'fkMode',
      label: 'Free Kick mode',
      required: true,
      defaultValue: ['challenge'],
      options: [
        { value: 'challenge', label: 'Challenge — fixed goal target' },
        { value: 'infinity', label: 'Infinity — survive from Easy to Pro' },
        { value: 'shrink', label: 'Shrink — the goal gets smaller' },
        { value: 'target', label: 'Bullseye — hit the ring, no keeper' },
        { value: 'penalty', label: 'Penalty — take turns shooting and saving' },
      ],
    },
  ],
};

export function challengeFormFor(
  matchType: PostType,
  dailyMode: DailyMode = 'comeback',
  flairs: readonly PostFlairChoice[] | null = [],
  freeKickMode: FreeKickFormMode = 'challenge'
): Form {
  const freeKickModeField: FormField = {
    type: 'select',
    name: 'fkMode',
    label: 'Free Kick mode',
    required: true,
    defaultValue: [freeKickMode],
    options: [
      {
        value: freeKickMode,
        label: FREE_KICK_FORM_LABEL[freeKickMode],
      },
    ],
  };
  const dailyFields: FormField[] =
    matchType === 'daily'
      ? [
          {
            type: 'select',
            name: 'dailyMode',
            label: 'Daily challenge type',
            required: true,
            defaultValue: [dailyMode],
            options: [{ value: dailyMode, label: DAILY_LABEL[dailyMode] }],
            helpText:
              dailyMode === 'survival'
                ? 'Start at Noob. Each goal you score raises the opponent and keeper up to Pro. Finish your goal target before your concession limit or the fixed five-minute cap. Fastest finishers rank first.'
                : dailyMode === 'target'
                  ? 'One player and a ball on an empty pitch. Targets appear one at a time on the far wall, in the same order for everyone. Most hits ranks first, then fewest shots. Pick the match length below.'
                  : dailyMode === 'turndown'
                  ? 'Each goal removes an outfielder from the team that concedes, until only its keeper is left. Five-minute cap: more players wins, equal fails. Fastest winners rank first.'
                  : 'Finish ahead at the whistle. No golden goal. To change type, cancel and reopen the creation menu.',
          },
        ]
      : [];
  const leadFields: FormField[] =
    matchType === 'daily' && dailyMode === 'hold-lead'
      ? [
          {
            type: 'select',
            name: 'startGoalsFor',
            label: 'Your starting lead',
            required: true,
            options: Array.from(
              { length: CUSTOM_MATCH.maxStartGoals },
              (_, i) => ({ value: String(i + 1), label: `${i + 1} - 0` })
            ),
          },
        ]
      : [];
  const survivalFields: FormField[] =
    matchType === 'daily' && dailyMode === 'survival'
      ? [
          {
            type: 'select',
            name: 'survivalGoals',
            label: 'Goals to win',
            required: true,
            options: Array.from({ length: DAILY.maxSurvivalGoals }, (_, i) => ({
              value: String(i + 1),
              label: String(i + 1),
            })),
          },
          {
            type: 'select',
            name: 'survivalConceded',
            label: 'Conceding goal limit',
            required: true,
            helpText: 'The run ends when the opponent reaches this many goals.',
            options: Array.from(
              { length: DAILY.maxSurvivalConceded },
              (_, i) => ({ value: String(i + 1), label: String(i + 1) })
            ),
          },
        ]
      : [];
  return {
    title: 'Create a Street Soccer match',
    description:
      matchType === 'tournament'
        ? `Create a Penalty Tournament: for ${TOURNAMENT.days} days players meet each other in shootouts (${TOURNAMENT.kicksEach} kicks each, then sudden death). Most wins takes it; the winner is announced in a comment.`
        : matchType === 'freekick'
        ? freeKickMode === 'penalty'
          ? 'Create a Penalty shootout post: players take turns shooting and saving against the computer, then sudden death until someone is ahead. Only wins rank.'
        : freeKickMode === 'target'
          ? 'Create a Bullseye post: choose team colours and lives. No keeper or wall: players score through a shrinking ring past obstacles, which use the wall colour. Most goals wins.'
        : freeKickMode === 'shrink'
          ? 'Create a Shrink post: choose team colours, lives and difficulty. The goal gets smaller after every goal; most goals wins.'
        : freeKickMode === 'infinity'
          ? 'Create an Infinity post: choose team colours and lives. Start at Easy, rise to Pro and keep scoring until lives run out.'
          : 'Create a Free Kick post: a Challenge with these settings, plus unlimited Practice.'
        : matchType === 'casual'
          ? 'Create a Custom post from your Reddit account. Players freely choose their formations, difficulty and match time.'
          : 'Create a post from your Reddit account. Ranked matches use these fixed settings; players can also choose unranked Custom.',
    acceptLabel: 'Create post',
    fields: [
      {
        type: 'select',
        name: 'matchType',
        label: 'Match type',
        required: true,
        defaultValue: [matchType],
        options: [{ value: matchType, label: POST_TYPE_LABEL[matchType] }],
        helpText:
          'To choose a different type, cancel and reopen Create Street Soccer match.',
      },
      {
        type: 'string',
        name: 'title',
        label: 'Post title',
        required: true,
      },
      {
        type: 'select',
        name: 'flairId',
        label: 'Post flair (optional)',
        defaultValue: ['none'],
        options: [
          { value: 'none', label: 'No flair' },
          ...(flairs ?? []).map((flair, index) => ({
            value: flair.id,
            label: flair.text.trim() || `Flair ${index + 1}`,
          })),
        ],
        helpText:
          flairs === null
            ? 'Flairs could not be loaded. Reopen this form to retry, or add flair after posting.'
            : flairs.length
              ? "Choose one of this community's post flairs."
              : "No post flairs are available. Add templates in the community's Post flair settings.",
      },
      {
        type: 'paragraph',
        name: 'description',
        label: 'Description (optional)',
        helpText: `Shown on the post before playing, up to ${CUSTOM_MATCH.descriptionMaxLength} characters`,
      },
      ...dailyFields,
      // A Tournament only chooses the two kits.
      // Every player sees themselves in the first shirt.
      ...(matchType === 'tournament'
        ? [penaltyKits('Your own shirt', "Opponent's shirt")]
        : []),
      ...(matchType === 'freekick' && freeKickMode === 'penalty'
        ? [freeKickModeField, ...penaltyFields]
        : matchType === 'freekick'
        ? [
            freeKickModeField,
            ...freeKickFields.filter(
              (field) =>
                freeKickMode === 'challenge' ||
                field.type === 'group' ||
                (field.type === 'select' &&
                  (field.name === 'fkLives' ||
                    (freeKickMode === 'shrink' &&
                      field.name === 'fkDifficulty')))
            ),
          ]
        : []),
      ...(['casual', 'freekick', 'tournament'].includes(matchType)
        ? []
        : matchFields
            .filter((field) => {
              if (matchType !== 'daily') return true;
              // Target Practice has no opponent.
              if (
                dailyMode === 'target' &&
                ((field.type === 'group' && field.label === 'AI team') ||
                  (field.type === 'select' && field.name === 'difficulty'))
              )
                return false;
              if (
                field.type === 'select' &&
                ['difficulty', 'durationSec'].includes(field.name) &&
                dailyMode === 'survival'
              )
                return false;
              if (
                field.type === 'select' &&
                field.name === 'durationSec' &&
                dailyMode === 'turndown'
              )
                return false;
              if (field.type === 'select' && field.name === 'startGoalsAgainst')
                return dailyMode === 'comeback' || dailyMode === 'chaos';
              return true;
            })
            // ... and no team: only the player's kit to choose.
            .map((field) =>
              dailyMode === 'target' &&
              matchType === 'daily' &&
              field.type === 'group'
                ? {
                    ...field,
                    label: 'Your kit',
                    fields: field.fields.filter(
                      (inner) =>
                        inner.type === 'select' && inner.name === 'homeJersey'
                    ),
                  }
                : field
            )
            .map((field) =>
              field.type === 'select' &&
              field.name === 'startGoalsAgainst' &&
              matchType === 'daily' &&
              dailyMode === 'comeback'
                ? {
                    ...field,
                    options: field.options.filter(
                      (option) => option.value !== '0'
                    ),
                  }
                : field
            )),
      ...leadFields,
      ...survivalFields,
      ...(matchType === 'daily' && dailyMode === 'chaos'
        ? ([
            {
              type: 'select',
              name: 'chaosEffect',
              label: 'Chaos effect',
              required: true,
              options: CHAOS_EFFECTS.map((value) => ({
                value,
                label: CHAOS_LABEL[value],
              })),
              helpText:
                'One effect for the whole match, identical for both teams.',
            },
            {
              type: 'number',
              name: 'chaosStrength',
              label: 'Effect strength (%)',
              required: true,
              defaultValue: 100,
              helpText:
                '100% = normal. Power/goals: 50-150%. Slippery speed + tackle reach: 100-150%. Goal size also scales end-wall height.',
            },
          ] satisfies FormField[])
        : []),
    ],
  };
}

const matchFields: FormField[] = [
  { type: 'group', label: "Player's team", fields: teamFields('home') },
  { type: 'group', label: 'AI team', fields: teamFields('away') },
  {
    type: 'select',
    name: 'difficulty',
    label: 'Bot difficulty',
    options: DIFFICULTIES.map((value) => ({
      value,
      label: capital(DIFFICULTY_LABEL[value].toLowerCase()),
    })),
    required: true,
  },
  {
    type: 'select',
    name: 'durationSec',
    label: `Match length (max ${formatClock(CUSTOM_MATCH.maxDurationSec)})`,
    options: DURATION_CHOICES.map((sec) => ({
      value: String(sec),
      label: formatClock(sec),
    })),
    required: true,
  },
  {
    type: 'select',
    name: 'startGoalsAgainst',
    label: 'Goals already conceded at kickoff',
    helpText: 'The AI starts this many goals up (0 = a normal 0-0 start)',
    options: Array.from({ length: CUSTOM_MATCH.maxStartGoals + 1 }, (_, n) => ({
      value: String(n),
      label: String(n),
    })),
    required: true,
  },
];

// A Free Kick post's Challenge settings (user request, 2026-11-11).
const numbers = (values: readonly number[], unit = '') =>
  values.map((n) => ({ value: String(n), label: `${n}${unit}` }));
const range = (lo: number, hi: number) =>
  Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const freeKickFields: FormField[] = [
  {
    type: 'group',
    label: 'Team colours',
    fields: [
      {
        type: 'select',
        name: 'fkKicker',
        label: "Kicker's team",
        options: options(JERSEY_COLORS),
        required: true,
      },
      {
        type: 'select',
        name: 'fkWall',
        label: "Wall's team",
        options: options(JERSEY_COLORS),
        required: true,
      },
    ],
  },
  {
    type: 'select',
    name: 'fkLives',
    label: 'Lives',
    helpText: 'Each miss costs one; the run ends when none are left.',
    options: numbers(range(1, FK.challengeMaxLives)),
    required: true,
  },
  {
    type: 'select',
    name: 'fkGoals',
    label: 'Goals to win',
    options: numbers(range(1, FK.challengeMaxGoals)),
    required: true,
  },
  {
    type: 'select',
    name: 'fkDistance',
    label: 'Shot distance from goal',
    helpText: `Everyone plays the same sequence, from up to ${FK.challengeDistanceRangeM} m nearer to further away, with harder angles after goals.`,
    options: numbers(FK.challengeDistanceChoicesM, ' m'),
    required: true,
  },
  {
    type: 'select',
    name: 'fkWallDistance',
    label: 'Wall distance from the ball',
    helpText: `The wall stands this far in front of the ball on every round (real walls stand about ${FK.challengeWallGapM} m away).`,
    options: numbers(FK.challengeWallGapChoicesM, ' m'),
    required: true,
  },
  {
    type: 'select',
    name: 'fkDifficulty',
    label: 'Difficulty',
    helpText:
      'Sets the wall and keeper for every round. Each goal moves the spot further out and wider.',
    options: DIFFICULTIES.map((value) => ({
      value,
      label: capital(DIFFICULTY_LABEL[value].toLowerCase()),
    })),
    required: true,
  },
];

// The two shirts of a penalty shootout, labelled for who wears them.
const penaltyKits = (mine: string, theirs: string): FormField => ({
    type: 'group',
    label: 'Team colours',
    fields: [
      {
        type: 'select',
        name: 'fkKicker',
        label: mine,
        options: options(JERSEY_COLORS),
        required: true,
      },
      {
        type: 'select',
        name: 'fkWall',
        label: theirs,
        options: options(JERSEY_COLORS),
        required: true,
      },
    ],
});

// A Penalty post: both teams' colours, the kicks each and the difficulty.
const penaltyFields: FormField[] = [
  penaltyKits("Player's team", "Computer's team"),
  {
    type: 'select',
    name: 'fkGoals',
    label: 'Penalties each',
    helpText: 'Level after these: sudden death until one side is ahead.',
    options: numbers(range(1, FK.penaltyTurns.max)),
    required: true,
  },
  {
    type: 'select',
    name: 'fkDifficulty',
    label: 'Difficulty',
    helpText:
      'Higher: a sharper keeper, better computer penalties and less honest hints.',
    options: DIFFICULTIES.map((value) => ({
      value,
      label: capital(DIFFICULTY_LABEL[value].toLowerCase()),
    })),
    required: true,
  },
];

export const challengeForm = challengeFormFor('daily');

// The form's starting values: the default match, or a rejected submission.
export function challengeFormData(values?: ChallengeValues): ChallengeValues {
  const d = DEFAULT_MATCH_CONFIG;
  const dailyMode = parseDailyMode(values?.dailyMode?.[0]) ?? 'comeback';
  return {
    flairId: ['none'],
    chaosEffect: ['power'],
    chaosStrength: 100,
    dailyMode: [dailyMode],
    startGoalsFor: ['1'],
    survivalGoals: [String(DAILY.survivalGoals)],
    survivalConceded: [String(DAILY.survivalConceded)],
    matchType: ['daily'],
    title: 'Street Soccer challenge',
    description: '',
    homeName: d.home.name,
    homeJersey: [d.home.jersey],
    homeFormation: [d.home.formation],
    awayName: d.away.name,
    awayJersey: [d.away.jersey],
    awayFormation: [d.away.formation],
    difficulty: [d.difficulty],
    durationSec: [String(d.durationSec)],
    startGoalsAgainst: [
      values?.matchType?.[0] === 'daily' && dailyMode !== 'chaos' ? '2' : '0',
    ],
    fkKicker: [FREE_KICK_CHALLENGE_DEFAULT.kicker],
    fkWall: [FREE_KICK_CHALLENGE_DEFAULT.wall],
    fkLives: [String(FREE_KICK_CHALLENGE_DEFAULT.lives)],
    fkGoals: [
      String(
        values?.fkMode?.[0] === 'penalty'
          ? FK.penaltyTurns.default
          : FREE_KICK_CHALLENGE_DEFAULT.goals
      ),
    ],
    fkDistance: [String(FREE_KICK_CHALLENGE_DEFAULT.distanceM)],
    fkWallDistance: [String(FREE_KICK_CHALLENGE_DEFAULT.wallGapM)],
    fkDifficulty: [FREE_KICK_CHALLENGE_DEFAULT.difficulty],
    ...values,
  };
}

// The submitted answers as a challenge, or why they can't be one. The
// config itself is checked by parseMatchConfig (shared with the client).
export function readChallenge(
  values: ChallengeValues,
  parse: (raw: unknown) => MatchConfig | string
): Challenge | string {
  const matchType =
    values.matchType === undefined
      ? 'daily'
      : parsePostType(values.matchType[0]);
  if (!matchType) return 'Choose a valid match type';
  const title = (values.title ?? '').trim();
  if (!title || title.length > CUSTOM_MATCH.titleMaxLength)
    return `Title: 1 to ${CUSTOM_MATCH.titleMaxLength} characters`;
  const description = (values.description ?? '').trim();
  if (description.length > CUSTOM_MATCH.descriptionMaxLength)
    return `Challenge text: at most ${CUSTOM_MATCH.descriptionMaxLength} characters`;
  let freeKick: FreeKickChallengeConfig | undefined;
  if (matchType === 'freekick') {
    const parsed = parseFreeKickChallenge({
      mode: values.fkMode?.[0],
      kicker: values.fkKicker?.[0],
      wall: values.fkWall?.[0],
      lives: Number(values.fkLives?.[0]),
      goals: Number(values.fkGoals?.[0]),
      distanceM: Number(values.fkDistance?.[0]),
      wallGapM: Number(values.fkWallDistance?.[0]),
      difficulty: values.fkDifficulty?.[0],
    });
    if (typeof parsed === 'string') return capital(parsed);
    freeKick = parsed;
  }
  if (matchType === 'tournament') {
    const parsed = parseFreeKickChallenge({
      mode: 'penalty',
      kicker: values.fkKicker?.[0],
      wall: values.fkWall?.[0],
      goals: TOURNAMENT.kicksEach,
      difficulty: TOURNAMENT.difficulty,
    });
    if (typeof parsed === 'string') return capital(parsed);
    freeKick = parsed;
  }
  if (
    matchType === 'casual' ||
    matchType === 'freekick' ||
    matchType === 'tournament'
  )
    return {
      ...(freeKick ? { freeKick } : {}),
      title,
      description,
      matchType,
      config: {
        ...DEFAULT_MATCH_CONFIG,
        mode: matchType === 'casual' ? 'casual' : 'competitive',
        locked: false,
      },
    };
  const dailyMode =
    matchType === 'daily' ? parseDailyMode(values.dailyMode?.[0]) : undefined;
  if (matchType === 'daily' && values.dailyMode !== undefined && !dailyMode)
    return 'Choose a valid Daily challenge type';
  const config = parse({
    ...(dailyMode
      ? {
          dailyMode,
          startGoalsFor:
            dailyMode === 'hold-lead' ? Number(values.startGoalsFor?.[0]) : 0,
        }
      : {}),
    ...(dailyMode === 'survival'
      ? {
          survivalGoals: Number(values.survivalGoals?.[0]),
          survivalConceded: Number(values.survivalConceded?.[0]),
        }
      : {}),
    ...(dailyMode === 'chaos'
      ? {
          chaosEffect: values.chaosEffect?.[0],
          chaosStrength: values.chaosStrength,
        }
      : {}),
    difficulty:
      dailyMode === 'survival'
        ? 'noob'
        : dailyMode === 'target'
          ? DEFAULT_MATCH_CONFIG.difficulty
          : values.difficulty?.[0],
    durationSec:
      dailyMode === 'survival'
        ? DAILY.survivalCapSec
        : dailyMode === 'turndown'
          ? DAILY.turndownCapSec
          : Number(values.durationSec?.[0]),
    startGoalsAgainst:
      dailyMode && dailyMode !== 'comeback' && dailyMode !== 'chaos'
        ? 0
        : Number(values.startGoalsAgainst?.[0]),
    // Target Practice shows the player's username, never a team.
    home: {
      ...(dailyMode === 'target'
        ? DEFAULT_MATCH_CONFIG.home
        : {
            name: values.homeName,
            formation: values.homeFormation?.[0],
          }),
      jersey: values.homeJersey?.[0],
    },
    // Target Practice has no AI team to fill in: any kit but ours.
    away:
      dailyMode === 'target'
        ? {
            ...DEFAULT_MATCH_CONFIG.away,
            jersey: values.homeJersey?.[0] === 'blue' ? 'pink' : 'blue',
          }
        : {
            name: values.awayName,
            jersey: values.awayJersey?.[0],
            formation: values.awayFormation?.[0],
          },
    locked: true,
    mode: 'competitive',
  });
  if (typeof config === 'string') return capital(config);
  return { title, description, matchType, config };
}

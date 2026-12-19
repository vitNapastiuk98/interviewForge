export interface PromptSlot {
  name: string;
}

export interface PromptDefinition {
  key: string;
  description: string;
  slots: PromptSlot[];
  defaultTemplate: string;
}

const makeSlot = (name: string) => ({ name, toString() { return name; } });

const slots = {
  topic: makeSlot('topic'),
  subtopics: makeSlot('subtopics'),
  difficulty: makeSlot('difficulty'),
  type: makeSlot('type'),
  count: makeSlot('count'),
  question: makeSlot('question'),
  keyPoints: makeSlot('keyPoints'),
  answer: makeSlot('answer'),
  exercise: makeSlot('exercise'),
  code: makeSlot('code'),
  scenario: makeSlot('scenario'),
  design: makeSlot('design'),
  company: makeSlot('company'),
  role: makeSlot('role'),
  runtime: makeSlot('runtime'),
  achievements: makeSlot('achievements'),
  companyName: makeSlot('companyName'),
  jobRole: makeSlot('jobRole'),
  companyInfo: makeSlot('companyInfo'),
  cvFileName: makeSlot('cvFileName'),
  cvText: makeSlot('cvText'),
  jobTitle: makeSlot('jobTitle'),
  jobUrl: makeSlot('jobUrl'),
  jobDescription: makeSlot('jobDescription'),
  files: makeSlot('files'),
  cvSituational: makeSlot('cvSituational'),
  hintLevel: makeSlot('hintLevel'),
  maxHints: makeSlot('maxHints'),
  userInput: makeSlot('userInput'),
  successfulExamples: makeSlot('successfulExamples'),
  focus: makeSlot('focus'),
};

export const PROMPT_DEFINITIONS: PromptDefinition[] = [
  {
    key: 'conceptual',
    description: 'Conceptual question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} conceptual interview question(s) about {{topic}} covering {{subtopics}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'coding',
    description: 'Coding question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.runtime, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} coding interview question(s) about {{topic}} covering {{subtopics}}. Target runtime: {{runtime}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'debugging',
    description: 'Debugging question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} debugging interview question(s) about {{topic}} covering {{subtopics}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'code-review',
    description: 'Code review question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} code review interview question(s) about {{topic}} covering {{subtopics}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'system-design',
    description: 'System design question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} system design interview question(s) about {{topic}} covering {{subtopics}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'behavioral',
    description: 'Behavioral question',
    slots: [slots.topic, slots.subtopics, slots.difficulty, slots.count],
    defaultTemplate: 'Generate {{count}} {{difficulty}} behavioral interview question(s) about {{topic}} covering {{subtopics}}. Return a JSON array with exactly that many items.',
  },
  {
    key: 'grading',
    description: 'Grade answer',
    slots: [slots.question, slots.keyPoints, slots.answer],
    defaultTemplate: 'Grade this answer:\nQuestion: {{question}}\nKey points: {{keyPoints}}\nAnswer: {{answer}}',
  },
  {
    key: 'follow-up',
    description: 'Generate follow-up',
    slots: [slots.question, slots.topic, slots.difficulty],
    defaultTemplate: 'Create one follow-up interview question about {{topic}} at {{difficulty}} difficulty that builds on this question: {{question}}. Return only JSON matching the supplied schema.',
  },
  {
    key: 'hint',
    description: 'Generate hint',
    slots: [slots.question, slots.keyPoints, slots.hintLevel, slots.maxHints],
    defaultTemplate: 'Provide hint level {{hintLevel}} of {{maxHints}} for question "{{question}}" with key points: {{keyPoints}}',
  },
  {
    key: 'practice-review',
    description: 'Review practice code',
    slots: [slots.exercise, slots.code],
    defaultTemplate: 'Review this code:\nExercise: {{exercise}}\nCode: {{code}}',
  },
  {
    key: 'design-feedback',
    description: 'Provide design feedback',
    slots: [slots.scenario, slots.design],
    defaultTemplate: 'Review this design:\nScenario: {{scenario}}\nDesign: {{design}}',
  },
  {
    key: 'design-scenario',
    description: 'Generate design scenario',
    slots: [slots.focus],
    defaultTemplate: 'Generate one system design interview scenario focused on: {{focus}}. Return JSON with a title and a brief that explains layout, accessibility, data flow, and trade-offs.',
  },
  {
    key: 'mock-company-context',
    description: 'Mock interview company context',
    slots: [slots.companyName, slots.jobRole, slots.companyInfo],
    defaultTemplate: 'Company name: {{companyName}}\nRole: {{jobRole}}\nInfo: {{companyInfo}}\n\nNever invent employment history, metrics, awards, dates, skills, or responsibilities. Only use the confirmed experiences supplied.',
  },
  {
    key: 'mock-cv-context',
    description: 'Mock interview CV context',
    slots: [slots.cvFileName, slots.cvText, slots.cvSituational],
    defaultTemplate: 'CV file: {{cvFileName}}\nCV text:\n{{cvText}}\nSituational: {{cvSituational}}\n\nNever invent employment history, metrics, awards, dates, skills, or responsibilities. Only use the confirmed experiences supplied.',
  },
  {
    key: 'cover-letter',
    description: 'Generate cover letter',
    slots: [slots.jobTitle, slots.company, slots.jobUrl, slots.jobDescription, slots.files, slots.userInput, slots.successfulExamples],
    defaultTemplate: 'Write a tailored cover letter for the job below.\n\nJob title: {{jobTitle}}\nCompany: {{company}}\nJob link: {{jobUrl}}\nJob description:\n{{jobDescription}}\n\nCandidate files and background:\n{{files}}\n\nCandidate notes:\n{{userInput}}\n\nLearning from previously accepted letters and the candidate revisions:\n{{successfulExamples}}\n\nInstructions: Use only facts present in the candidate files and notes. Never invent employers, dates, metrics, or skills. Mirror the job requirements and keywords. Keep it concise (250-400 words), professional, and plain text with no markdown. Address the hiring manager, name the role and company when known, and do not include placeholder brackets.',
  },
  {
    key: 'cv-generate',
    description: 'Generate tailored CV',
    slots: [slots.jobTitle, slots.company, slots.jobUrl, slots.jobDescription, slots.files, slots.userInput, slots.successfulExamples],
    defaultTemplate: 'Create a tailored Markdown CV (resume) for the job below.\n\nTarget role: {{jobTitle}}\nTarget company: {{company}}\nJob link: {{jobUrl}}\nJob description:\n{{jobDescription}}\n\nCandidate files and background:\n{{files}}\n\nCandidate notes:\n{{userInput}}\n\nLearning from previously accepted CVs and the candidate revisions:\n{{successfulExamples}}\n\nInstructions: Use Markdown headings and bullet lists. Tailor the summary, skills, and experience emphasis to the job description. Use only facts from the candidate files and notes; never invent employers, dates, degrees, metrics, or skills. If a fact is unknown, leave it out. Return only the CV.',
  },
];

export const PROMPT_KEYS = PROMPT_DEFINITIONS.map((d) => d.key);

export function renderTemplate(definition: PromptDefinition, values: Record<string, string>): string {
  return definition.defaultTemplate.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return key in values ? values[key] : match;
  });
}

export function renderPrompt(key: string, values: Record<string, string>): string {
  const definition = PROMPT_DEFINITIONS.find(d => d.key === key);
  if (!definition) {
    throw new Error(`Unknown prompt key: ${key}`);
  }
  return renderTemplate(definition, values);
}

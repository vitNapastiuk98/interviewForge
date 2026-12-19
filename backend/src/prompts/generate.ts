export const generatePrompt = `
Generate a {{type}} question for {{topic}}.
Difficulty: {{difficulty}}
{{#subtopics}}
Cover: {{subtopics}}
{{/subtopics}}

Expected key points:
{{expectedKeyPoints}}

{{#hints}}
Hints:
{{hints}}
{{/hints}}

Follow-up: {{followUp}}
`;

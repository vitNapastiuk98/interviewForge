export const gradePrompt = `
Grade the following answer:

Question: {{question}}
Expected key points: {{expectedKeyPoints}}
User answer: {{answer}}

Provide:
1. Score (0-10)
2. Feedback on what was covered/missed
3. Specific improvements
`;

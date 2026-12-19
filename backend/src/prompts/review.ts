export const reviewCodePrompt = `
Review this code submission:

Exercise: {{exercise}}
Code:
\`\`\`
{{code}}
\`\`\`

Provide feedback on:
1. Correctness
2. Code quality
3. Edge cases
4. Suggestions for improvement
`;

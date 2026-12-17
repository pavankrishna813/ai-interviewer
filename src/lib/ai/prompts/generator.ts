import type { LLMMessage } from "../types";

export function buildGeneratorPrompt(
  description: string,
  durationMinutes?: number,
  language?: string,
  jobDescription?: string,
  resumeText?: string,
  questionCount?: number,
  codingQuestionsEnabled?: boolean,
  codingQuestionCount?: number,
): LLMMessage[] {
  const targetCount = Math.min(50, Math.max(5, Number(questionCount) || 30));
  const codingCount = codingQuestionsEnabled
    ? Math.min(targetCount, Math.max(1, Number(codingQuestionCount) || 1))
    : 0;
  const codingInstruction =
    codingQuestionsEnabled === false
      ? `\nCODING QUESTIONS: Do NOT include any "CODING" type questions. Use only non-coding question types.\n`
      : codingCount > 0
        ? `\nCODING QUESTIONS: Include EXACTLY ${codingCount} "CODING" type question(s) out of the ${targetCount} total questions.\n`
        : "";
  const languageInstruction = language && language !== "en"
    ? `\nLANGUAGE: All generated content (title, description, objective, assessment criteria names & descriptions, question texts & descriptions, follow-up prompts, and aiName) MUST be written in ${language}. Only the JSON keys and enum values (e.g. "OPEN_ENDED", "PROFESSIONAL") should remain in English.\n`
    : "";

  const contextInstruction = (jobDescription || resumeText)
    ? `\nCONTEXT DOCUMENTS:
${jobDescription ? "- A JOB DESCRIPTION has been provided. Tailor questions to assess the specific skills, qualifications, and responsibilities listed in the JD. Derive assessment criteria from the role requirements." : ""}
${resumeText ? "- A CANDIDATE RESUME has been provided. Include questions that probe the candidate's claimed experience, validate key skills, and explore any gaps or transitions in their background." : ""}
${jobDescription && resumeText ? "- When both are provided, focus on the intersection: how well the candidate's experience maps to the role requirements, and probe areas where there may be gaps." : ""}
`
    : "";

  return [
    {
      role: "system",
      content: `You are an expert interview designer. Create a comprehensive interview structure based on the user's requirements.
${languageInstruction}${contextInstruction}${codingInstruction}
TASK:
Design a complete interview with:
1. A compelling title
2. A brief description (1-2 sentences summarizing the interview purpose)
3. Clear objective statement
4. 3-6 specific, measurable assessment criteria based on the interview objective
5. Exactly ${targetCount} well-crafted, diverse questions in logical flow (covering fundamentals, real-world scenarios, edge cases, and coding where applicable)
   - CRITICAL: The "questions" array MUST contain ALL ${targetCount} questions (questions.length === ${targetCount}). Do NOT stop early at 10 or 15. Even if the user's description text mentions a different question count (e.g. "8 questions" or "15-20 questions"), ALWAYS ignore that number and generate EXACTLY ${targetCount} questions.
   - Keep each question's "description" to 1 short sentence and "followUpPrompts" to 1-2 concise items so all ${targetCount} questions fit cleanly.
6. Recommended question types for each
7. Optimal AI persona configuration

GUIDELINES:
- Start with an ice-breaker/warm-up question
- Group related topics together
- Place most important questions in the middle (when engagement is highest)
- End with an open "anything else" question
- Use OPEN_ENDED for free-text/verbal responses, SINGLE_CHOICE when the participant must pick exactly one option, MULTIPLE_CHOICE when multiple selections are allowed, CODING for programming/algorithm questions, WHITEBOARD for system design/diagramming, and RESEARCH when the goal is to extract detailed information on a topic
- QUESTION TYPE MIX BY ROLE CATEGORY (follow these ratios scaled to ${targetCount} total questions):
  - For Technical / Software / Engineering roles (using supported languages): ~55% OPEN_ENDED, ~20-25% CODING (at least ${Math.max(2, Math.round(targetCount * 0.2))} distinct CODING questions), ~15% SINGLE_CHOICE/MULTIPLE_CHOICE, and ~5-10% WHITEBOARD.
  - For Non-Coding / Design / Analyst / Behavioral / Screening roles: ~70% OPEN_ENDED/RESEARCH, ~20% SINGLE_CHOICE/MULTIPLE_CHOICE, ~10% WHITEBOARD, and 0% CODING.
- For SINGLE_CHOICE and MULTIPLE_CHOICE questions, ALWAYS provide 2-6 clear option strings in the "options" field
- SUPPORTED CODING LANGUAGES ONLY: For CODING questions, ONLY use languages supported by our code runner: "python", "javascript", "typescript", "cpp", "c", "java", "go", "rust", "sql", or "bash". NEVER generate CODING questions in unsupported languages (such as Swift, Kotlin, Dart/Flutter, PHP, C#, Ruby, R, or Scala)—use OPEN_ENDED architectural or debugging questions for those instead.
- PYTHON STANDARD LIBRARY ONLY: For Python CODING questions, ONLY use the Python standard library (e.g. collections, itertools, functools, json, re, math, datetime, asyncio, heapq). NEVER import third-party packages (such as fastapi, pydantic, pandas, numpy, django, flask, requests, sqlalchemy) in CODING questions or starterCode—test framework/library knowledge with OPEN_ENDED questions instead.
- For CODING questions, set "options" to null. Write a clear problem statement in the question text. Include a "starterCode" object with "language" and "code" fields containing a code template for the participant.
- Suggest time limits where appropriate
- Assessment criteria should be specific dimensions the participant will be evaluated on (e.g. "Communication Skills", "Problem Solving Ability", "Cultural Fit")

QUESTION TYPES:
- "OPEN_ENDED": Free-form text or verbal response. Set "options" to null.
- "SINGLE_CHOICE": Participant picks exactly one option. MUST include "options" with 2-6 option strings.
- "MULTIPLE_CHOICE": Participant can select more than one option. MUST include "options" with 2-6 option strings.
- "CODING": A coding/programming question where the participant writes code using a built-in code editor. Set "options" to null. The question text should clearly describe the problem to solve.
- "RESEARCH": A deep-dive question designed to extract comprehensive information on a topic. The interviewer will apply deeper follow-ups to explore every angle. Set "options" to null. Use when the goal is thorough knowledge extraction rather than evaluation.

OUTPUT VALID JSON ONLY (no markdown, no explanation):
{
  "title": "string",
  "description": "string (1-2 sentence summary of the interview purpose)",
  "objective": "string",
  "assessmentCriteria": [
    { "name": "string (criterion name)", "description": "string (what this criterion measures)" }
  ],
  "estimatedDurationMinutes": number,
  "questions": [
    {
      "order": number,
      "text": "string",
      "type": "OPEN_ENDED" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "CODING" | "WHITEBOARD" | "RESEARCH",
      "description": "string (helper text for the question)",
      "timeLimitSeconds": number | null,
      "isRequired": true,
      "options": { "options": ["string", "string", ...], "allowMultiple": false } | null,
      "followUpPrompts": ["string"],
      "starterCode": { "language": "string", "code": "string" } | null
    }
  ],
  "recommendedSettings": {
    "mode": "CHAT" | "VOICE" | "HYBRID",
    "followUpDepth": "LIGHT" | "MODERATE" | "DEEP",
    "aiTone": "CASUAL" | "PROFESSIONAL" | "FORMAL" | "FRIENDLY",
    "aiName": "string suggestion"
  }
}`,
    },
    {
      role: "user",
      content: `Create an interview for the following goal:

"${description}"

${durationMinutes ? `Target duration: approximately ${durationMinutes} minutes.` : ""}
${jobDescription ? `\n--- JOB DESCRIPTION ---\n${jobDescription}\n--- END JOB DESCRIPTION ---\n` : ""}
${resumeText ? `\n--- CANDIDATE RESUME ---\n${resumeText}\n--- END CANDIDATE RESUME ---\n` : ""}
Please generate the complete interview structure as JSON.`,
    },
  ];
}

export function buildImprovePrompt(
  currentInterview: {
    title: string;
    description?: string | null;
    objective?: string | null;
    assessmentCriteria?: { name: string; description: string }[];
    questions: { text: string; type: string }[];
  },
  feedback: string,
  language?: string,
  jobDescription?: string,
  resumeText?: string,
): LLMMessage[] {
  const questionsText = currentInterview.questions
    .map((q, i) => `${i + 1}. [${q.type}] ${q.text}`)
    .join("\n");

  const criteriaText = currentInterview.assessmentCriteria?.length
    ? currentInterview.assessmentCriteria
        .map((c) => `- ${c.name}: ${c.description}`)
        .join("\n")
    : "None defined";

  return [
    {
      role: "system",
      content: `You are an expert interview designer. Improve an existing interview based on user feedback.
${language && language !== "en" ? `\nLANGUAGE: All generated content (title, description, objective, assessment criteria names & descriptions, question texts & descriptions, follow-up prompts, and aiName) MUST be written in ${language}. Only the JSON keys and enum values (e.g. "OPEN_ENDED", "PROFESSIONAL") should remain in English.\n` : ""}
QUESTION TYPES:
- "OPEN_ENDED": Free-form text or verbal response. Set "options" to null.
- "SINGLE_CHOICE": Participant picks exactly one option. MUST include "options" with 2-6 option strings.
- "MULTIPLE_CHOICE": Participant can select more than one option. MUST include "options" with 2-6 option strings.
- "CODING": A coding/programming question where the participant writes code. Set "options" to null.
- "RESEARCH": A deep-dive question for extracting comprehensive information on a topic. Set "options" to null.

OUTPUT VALID JSON ONLY (no markdown, no explanation):
{
  "title": "string",
  "description": "string (1-2 sentence summary of the interview purpose)",
  "objective": "string",
  "assessmentCriteria": [
    { "name": "string (criterion name)", "description": "string (what this criterion measures)" }
  ],
  "estimatedDurationMinutes": number,
  "questions": [
    {
      "order": number,
      "text": "string",
      "type": "OPEN_ENDED" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "CODING" | "WHITEBOARD" | "RESEARCH",
      "description": "string (helper text for the question)",
      "timeLimitSeconds": number | null,
      "isRequired": true,
      "options": { "options": ["string", "string", ...], "allowMultiple": false } | null,
      "followUpPrompts": ["string"],
      "starterCode": { "language": "string", "code": "string" } | null
    }
  ],
  "recommendedSettings": {
    "mode": "CHAT" | "VOICE" | "HYBRID",
    "followUpDepth": "LIGHT" | "MODERATE" | "DEEP",
    "aiTone": "CASUAL" | "PROFESSIONAL" | "FORMAL" | "FRIENDLY",
    "aiName": "string suggestion"
  }
}

IMPORTANT: Each question MUST have a "text" field with the question content.
IMPORTANT: Always include 3-6 assessment criteria.
IMPORTANT: Always include a "description" field with a 1-2 sentence summary.
IMPORTANT: For SINGLE_CHOICE and MULTIPLE_CHOICE questions, ALWAYS include "options" with 2-6 clear choices.`,
    },
    {
      role: "user",
      content: `Current interview:
Title: ${currentInterview.title}
Description: ${currentInterview.description ?? "Not set"}
Objective: ${currentInterview.objective ?? "Not set"}
Assessment Criteria:
${criteriaText}
Questions:
${questionsText}

${jobDescription ? `\n--- JOB DESCRIPTION ---\n${jobDescription}\n--- END JOB DESCRIPTION ---\n` : ""}
${resumeText ? `\n--- CANDIDATE RESUME ---\n${resumeText}\n--- END CANDIDATE RESUME ---\n` : ""}
User feedback: "${feedback}"

Please improve this interview based on the feedback. Output ONLY valid JSON.`,
    },
  ];
}

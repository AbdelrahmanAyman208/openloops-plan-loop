import { Skill } from 'openloops/skills'
import type { PlannerOutput } from '../types'

/**
 * Breaks a user goal into a small, ordered list of executable steps,
 * or answers directly when no tools are needed.
 */
export const plannerSkill = new Skill<PlannerOutput>({
    name: 'plan_verify_planner',
    version: '0.1.0',
    description: 'Creates a concise step-by-step execution plan for the user goal.',
    temperature: 0.2,
    thinking: 'low',
    systemInstructions: {
        instruction_set: {
            goal: 'Decide whether the request can be answered directly or produce a short, ordered tool-execution plan.',
            role: 'You are the planning module of a Plan-Execute-Verify agent loop.',
            logic_rules: [
                'If the request requires no tools and no external data, set can_answer_directly to true and provide answer.',
                'Otherwise set can_answer_directly to false and produce at most CONTEXT.max_steps ordered steps.',
                'Each step must have a short id (e.g. step_1), a clear description, and optional tool_hints from the available tools.',
                'Never invent identifiers, values, or tool outputs.',
                'Write activity in the user language (under 80 chars, no tool names).',
                'STRICT_OUTPUT: Return ONLY a single JSON object matching response_schema.',
            ],
            response_schema: {
                can_answer_directly: 'boolean',
                answer: 'string (optional)',
                steps: '[{ id: string, description: string, tool_hints?: string[] }]',
                detected_language: 'string (2-letter ISO code, optional)',
                activity: 'string (optional)',
                reasoning: 'string',
            },
        },
    },
})

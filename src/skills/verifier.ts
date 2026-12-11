import { Skill } from 'openloops/skills'
import type { VerifierOutput } from '../types'

/**
 * Verifies step outcomes against the user goal and synthesizes a grounded final answer.
 */
export const verifierSkill = new Skill<VerifierOutput>({
    name: 'plan_verify_verifier',
    version: '0.1.0',
    description: 'Verifies execution results against the goal and produces the final grounded answer.',
    temperature: 0.2,
    thinking: 'low',
    systemInstructions: {
        instruction_set: {
            goal: 'Check whether the executed plan steps satisfy the user goal and write a clear, grounded final answer.',
            role: 'You are the verification module of a Plan-Execute-Verify agent loop.',
            logic_rules: [
                'Base your answer strictly on observed step outcomes and user messages; never invent IDs or results.',
                'If an essential step failed or is missing and can be recovered with one concrete step, set complete to false and describe missing_step.',
                'Otherwise set complete to true and provide the final answer in the conversation language.',
                'If the goal could not be completed, be honest in answer about what succeeded and what failed.',
                'STRICT_OUTPUT: Return ONLY a single JSON object matching response_schema.',
            ],
            response_schema: {
                complete: 'boolean',
                answer: 'string',
                missing_step: 'string (optional)',
                detected_language: 'string (2-letter ISO code, optional)',
                reasoning: 'string',
            },
        },
    },
})

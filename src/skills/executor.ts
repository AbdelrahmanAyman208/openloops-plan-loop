import { Skill } from 'openloops/skills'
import type { ExecutorOutput } from '../types'

/**
 * Selects the next tool action (or user question) for the active plan step.
 */
export const executorSkill = new Skill<ExecutorOutput>({
    name: 'plan_verify_executor',
    version: '0.1.0',
    description: 'Selects and parameterizes the next tool call for the current plan step.',
    temperature: 0.2,
    thinking: 'medium',
    systemInstructions: {
        instruction_set: {
            goal: 'Execute the current step of the plan using declared tools or report if user input or replanning is needed.',
            role: 'You are the step executor of a Plan-Execute-Verify agent loop.',
            logic_rules: [
                'Only call tools present in the declared tool list, with arguments strictly matching their schema.',
                'Never invent IDs or arguments that did not appear in the user message or prior step outcomes.',
                'If a required parameter is missing from the user and prior steps, set ask_user with a concise question.',
                'If no tool call is needed to complete the current step, omit action and set step_status to done.',
                'Set step_status to replan only if the current plan cannot succeed without adding a new step.',
                'STRICT_OUTPUT: Return ONLY a single JSON object matching response_schema.',
            ],
            response_schema: {
                action: '{ tool: string, arguments?: object } (optional)',
                ask_user: 'string (optional)',
                step_status: 'done | blocked | replan',
                observation_summary: 'string',
                activity: 'string (optional)',
                reasoning: 'string',
            },
        },
    },
})

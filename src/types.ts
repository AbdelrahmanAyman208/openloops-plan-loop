import type { Author } from 'openloops/core'

export type PlanStepStatus = 'pending' | 'done' | 'blocked'

export interface PlanStep {
    id: string
    description: string
    toolHints?: string[]
    status: PlanStepStatus
    outcome?: string
}

export interface ExecutionPlan {
    goal: string
    steps: PlanStep[]
    currentStepIndex: number
    replansUsed: number
    verified?: boolean
}

export interface PlanVerifyLoopOptions {
    /** Maximum number of plan steps executed per task. Defaults to `6`. */
    maxSteps?: number
    /** Maximum number of recovery replans triggered by executor or verifier. Defaults to `1`. */
    maxReplans?: number
    /** Whether to run `fastResponder` before planning in interactive mode. Defaults to `true`. */
    useFastResponder?: boolean
    /** Whether to run the final verification skill before replying. Defaults to `true`. */
    requireVerification?: boolean
    /** Optional author metadata recorded on the loop. */
    author?: Author
}

export interface PlannerOutput {
    can_answer_directly: boolean
    answer?: string
    steps: Array<{
        id: string
        description: string
        tool_hints?: string[]
    }>
    detected_language?: string
    activity?: string
    reasoning: string
}

export interface ExecutorOutput {
    action?: {
        tool: string
        arguments?: Record<string, unknown>
    }
    ask_user?: string
    step_status: 'done' | 'blocked' | 'replan'
    observation_summary: string
    activity?: string
    reasoning: string
}

export interface VerifierOutput {
    complete: boolean
    answer: string
    missing_step?: string
    detected_language?: string
    reasoning: string
}

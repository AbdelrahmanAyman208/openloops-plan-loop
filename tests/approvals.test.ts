import { AgentStatus } from 'openloops/core'
import { PlanVerifyLoop, executorSkill, plannerSkill, verifierSkill } from '../src'
import { createFakeLoopEnv } from './helpers'

describe('PlanVerifyLoop approvals and user questions', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('pauses for destructive tool approval and executes the approved action on resume without re-calling executorSkill', async () => {
        const env = createFakeLoopEnv({
            message: 'Refund order 99',
            requiresApproval: action => action.name === 'issue_refund' && !action.approved,
        })
        const loop = new PlanVerifyLoop({ useFastResponder: false })

        jest.spyOn(plannerSkill, 'run').mockResolvedValueOnce({
            can_answer_directly: false,
            steps: [{ id: 'step_1', description: 'Issue refund for order 99', tool_hints: ['issue_refund'] }],
            reasoning: 'Refund requested',
            responseId: 'r1',
            costInUsd: 0,
            callInfo: {} as any,
        })

        const execSpy = jest.spyOn(executorSkill, 'run').mockResolvedValueOnce({
            action: { tool: 'issue_refund', arguments: { orderId: '99' } },
            step_status: 'done',
            observation_summary: 'Refund submitted',
            reasoning: 'Call issue_refund',
            responseId: 'r2',
            costInUsd: 0,
            callInfo: {} as any,
        })

        jest.spyOn(verifierSkill, 'run').mockResolvedValueOnce({
            complete: true,
            answer: 'Refund for order 99 has been issued.',
            reasoning: 'Confirmed and executed',
            responseId: 'r3',
            costInUsd: 0,
            callInfo: {} as any,
        })

        await loop.nodes.plan.call(loop, env.ctx, env.harness)
        await loop.nodes.execute.call(loop, env.ctx, env.harness)

        // Should have paused for approval before running the action
        expect(env.approvalsRequested).toHaveLength(1)
        expect(env.executedActions).toHaveLength(0)
        expect(env.ctx.chat.state?.status).toBe(AgentStatus.AWAITING_USER_CONFIRMATION)

        // Simulate Agent.resolveConfirmation() approving pending actions on the task
        env.ctx.chat.activeTask!.approvePending()

        await loop.nodes.execute.call(loop, env.ctx, env.harness)

        // Executor skill must NOT be called a second time; approved readyAction runs immediately
        expect(execSpy).toHaveBeenCalledTimes(1)
        expect(env.executedActions).toHaveLength(1)
        expect(env.executedActions[0].name).toBe('issue_refund')
        expect(env.nextNodes.at(-1)).toBe(loop.nodes.verify)

        await loop.nodes.verify.call(loop, env.ctx, env.harness)
        expect(env.replies).toEqual(['Refund for order 99 has been issued.'])
        expect(env.completedTasks).toHaveLength(1)
    })

    it('pauses with AWAITING_USER_INPUT when executor asks a question in interactive mode', async () => {
        const env = createFakeLoopEnv({ message: 'Cancel my order' })
        const loop = new PlanVerifyLoop({ useFastResponder: false })

        jest.spyOn(plannerSkill, 'run').mockResolvedValueOnce({
            can_answer_directly: false,
            steps: [{ id: 'step_1', description: 'Cancel the order' }],
            reasoning: 'Plan created',
            responseId: 'r1',
            costInUsd: 0,
            callInfo: {} as any,
        })

        jest.spyOn(executorSkill, 'run').mockResolvedValueOnce({
            ask_user: 'Which order ID would you like to cancel?',
            step_status: 'blocked',
            observation_summary: 'Waiting for order ID',
            reasoning: 'Missing order ID',
            responseId: 'r2',
            costInUsd: 0,
            callInfo: {} as any,
        })

        await loop.nodes.plan.call(loop, env.ctx, env.harness)
        await loop.nodes.execute.call(loop, env.ctx, env.harness)

        expect(env.ctx.chat.state?.status).toBe(AgentStatus.AWAITING_USER_INPUT)
        expect(env.replies).toEqual(['Which order ID would you like to cancel?'])
        expect(env.nextNodes.at(-1)).toBe(loop.nodes.execute)
    })
})

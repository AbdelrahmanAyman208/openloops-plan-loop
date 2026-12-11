import { AgentStatus } from 'openloops/core'
import { fastResponder } from 'openloops/loops'
import { PlanVerifyLoop, executorSkill, plannerSkill, verifierSkill } from '../src'
import { createFakeLoopEnv } from './helpers'

describe('PlanVerifyLoop', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('exposes valid AgentLoop metadata and initialNode', () => {
        const loop = new PlanVerifyLoop()
        expect(loop.name).toBe('plan-verify')
        expect(loop.version).toBe('0.1.0')
        expect(loop.initialNode).toBe(loop.nodes.fast_responder)

        const noFast = new PlanVerifyLoop({ useFastResponder: false })
        expect(noFast.initialNode).toBe(noFast.nodes.plan)
    })

    it('answers directly via fast_responder when no tools are needed', async () => {
        const env = createFakeLoopEnv({ message: 'hi there' })
        const loop = new PlanVerifyLoop()

        jest.spyOn(fastResponder, 'run').mockResolvedValueOnce({
            can_answer: true,
            answer: 'Hello! How can I help?',
            reasoning: 'greeting',
            detected_language: 'en',
            title: 'Greeting',
            responseId: 'r1',
            costInUsd: 0,
            callInfo: {} as any,
        })

        await loop.nodes.fast_responder.call(loop, env.ctx, env.harness)

        expect(env.replies).toEqual(['Hello! How can I help?'])
        expect(env.setLanguageCalls).toEqual(['en'])
        expect(env.setTitleCalls).toEqual(['Greeting'])
        expect(env.ctx.chat.state?.status).toBe(AgentStatus.IDLE)
    })

    it('skips fast_responder in autonomous mode and moves straight to plan', async () => {
        const env = createFakeLoopEnv({ message: 'daily digest', executionMode: 'autonomous' })
        const loop = new PlanVerifyLoop()
        const fastSpy = jest.spyOn(fastResponder, 'run')

        await loop.nodes.fast_responder.call(loop, env.ctx, env.harness)

        expect(fastSpy).not.toHaveBeenCalled()
        expect(env.nextNodes.at(-1)).toBe(loop.nodes.plan)
    })

    it('runs plan -> execute -> verify and completes the task with workspace persistence', async () => {
        const env = createFakeLoopEnv({ message: 'Look up order 42' })
        const loop = new PlanVerifyLoop({ maxSteps: 3 })

        jest.spyOn(plannerSkill, 'run').mockResolvedValueOnce({
            can_answer_directly: false,
            steps: [{ id: 'step_1', description: 'Fetch order 42', tool_hints: ['get_order'] }],
            detected_language: 'en',
            activity: 'Planning order lookup',
            reasoning: 'Need order tool',
            responseId: 'r1',
            costInUsd: 0.001,
            callInfo: {} as any,
        })

        jest.spyOn(executorSkill, 'run').mockResolvedValueOnce({
            action: { tool: 'get_order', arguments: { id: '42' } },
            step_status: 'done',
            observation_summary: 'Order 42 is shipped',
            activity: 'Checking order 42',
            reasoning: 'Calling get_order',
            responseId: 'r2',
            costInUsd: 0.001,
            callInfo: {} as any,
        })

        jest.spyOn(verifierSkill, 'run').mockResolvedValueOnce({
            complete: true,
            answer: 'Order 42 has already shipped.',
            detected_language: 'en',
            reasoning: 'Verified from step_1 output',
            responseId: 'r3',
            costInUsd: 0.001,
            callInfo: {} as any,
        })

        await loop.nodes.plan.call(loop, env.ctx, env.harness)
        expect(env.nextNodes.at(-1)).toBe(loop.nodes.execute)

        await loop.nodes.execute.call(loop, env.ctx, env.harness)
        expect(env.executedActions).toHaveLength(1)
        expect(env.executedActions[0].name).toBe('get_order')
        expect(env.nextNodes.at(-1)).toBe(loop.nodes.verify)

        await loop.nodes.verify.call(loop, env.ctx, env.harness)
        expect(env.replies).toEqual(['Order 42 has already shipped.'])
        expect(env.completedTasks).toHaveLength(1)
        expect(env.ctx.chat.state?.status).toBe(AgentStatus.IDLE)
        expect(env.nextNodes.at(-1)).toBe(loop.initialNode)
    })

    it('supports bounded verifier recovery when missing_step is returned', async () => {
        const env = createFakeLoopEnv({ message: 'Audit order 42' })
        const loop = new PlanVerifyLoop({ maxSteps: 4, maxReplans: 1 })

        jest.spyOn(plannerSkill, 'run').mockResolvedValueOnce({
            can_answer_directly: false,
            steps: [{ id: 'step_1', description: 'Check order' }],
            reasoning: 'Initial plan',
            responseId: 'r1',
            costInUsd: 0,
            callInfo: {} as any,
        })

        jest.spyOn(executorSkill, 'run')
            .mockResolvedValueOnce({
                step_status: 'done',
                observation_summary: 'Order found',
                reasoning: 'step 1 done',
                responseId: 'r2',
                costInUsd: 0,
                callInfo: {} as any,
            })
            .mockResolvedValueOnce({
                step_status: 'done',
                observation_summary: 'Invoice verified',
                reasoning: 'step 2 done',
                responseId: 'r4',
                costInUsd: 0,
                callInfo: {} as any,
            })

        jest.spyOn(verifierSkill, 'run')
            .mockResolvedValueOnce({
                complete: false,
                answer: 'Missing invoice check.',
                missing_step: 'Verify invoice status',
                reasoning: 'Need invoice check',
                responseId: 'r3',
                costInUsd: 0,
                callInfo: {} as any,
            })
            .mockResolvedValueOnce({
                complete: true,
                answer: 'Order 42 and its invoice are both valid.',
                reasoning: 'All steps verified',
                responseId: 'r5',
                costInUsd: 0,
                callInfo: {} as any,
            })

        await loop.nodes.plan.call(loop, env.ctx, env.harness)
        await loop.nodes.execute.call(loop, env.ctx, env.harness)
        await loop.nodes.verify.call(loop, env.ctx, env.harness)

        expect(env.nextNodes.at(-1)).toBe(loop.nodes.execute)

        await loop.nodes.execute.call(loop, env.ctx, env.harness)
        await loop.nodes.verify.call(loop, env.ctx, env.harness)

        expect(env.replies).toEqual(['Order 42 and its invoice are both valid.'])
        expect(env.completedTasks).toHaveLength(1)
    })
})

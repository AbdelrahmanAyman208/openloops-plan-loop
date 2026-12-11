import { AgentLoop, AgentStatus, type Author, type Harness, type RunContext } from 'openloops/core'
import { fastResponder } from 'openloops/loops'
import type { AgentAction } from 'openloops/tasks'
import { executorSkill, plannerSkill, verifierSkill } from './skills'
import type { ExecutionPlan, PlanStep, PlanVerifyLoopOptions } from './types'

const PLAN_WORKSPACE_KEY = 'plan'
const DEFAULT_MAX_STEPS = 6
const DEFAULT_MAX_REPLANS = 1
const MAX_ACTIVITY_CHARS = 80
const DEFAULT_AUTHOR: Author = {
    name: 'AbdelrahmanAyman208',
    email: '20224767@fue.edu.eg',
}

function sanitizeActivity (value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined
    const cleaned = value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_ACTIVITY_CHARS)
    return cleaned || undefined
}

function updateLanguage (ctx: RunContext, code: unknown): void {
    if (typeof code !== 'string') return
    const normalized = code.trim().toLowerCase()
    if (/^[a-z]{2}$/.test(normalized)) ctx.chat.state?.setLanguage(normalized)
}

function summarizeAction (action: AgentAction): { status: 'done' | 'blocked'; outcome: string } {
    if (action.status === 'failed') {
        const message = action.error?.message ?? 'Action failed'
        return { status: 'blocked', outcome: `${action.name} failed: ${message}` }
    }

    const payload = action.outputRef
        ? `Saved to workspace (${action.outputRef})`
        : JSON.stringify(action.output ?? 'ok')

    return { status: 'done', outcome: `${action.name} -> ${payload}` }
}

/**
 * A Plan-Execute-Verify `AgentLoop` for `openloops`.
 *
 * 1. `fast_responder` (optional): handles greetings and general conversation directly.
 * 2. `plan`: decomposes tool-requiring goals into `PlanStep[]` persisted in `harness.workspace`.
 * 3. `execute`: runs one step at a time via `harness.runAction`, honoring `requestApproval` and `ask_user`.
 * 4. `verify`: checks outcomes against the goal, triggers bounded recovery if needed, and delivers the final answer.
 */
export class PlanVerifyLoop extends AgentLoop {
    private readonly maxSteps: number
    private readonly maxReplans: number
    private readonly useFastResponder: boolean
    private readonly requireVerification: boolean
    private readonly _author: Author

    constructor (options: PlanVerifyLoopOptions = {}) {
        super()
        this.maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_MAX_STEPS)
        this.maxReplans = Math.max(0, options.maxReplans ?? DEFAULT_MAX_REPLANS)
        this.useFastResponder = options.useFastResponder ?? true
        this.requireVerification = options.requireVerification ?? true
        this._author = options.author ?? DEFAULT_AUTHOR
    }

    get initialNode () {
        return this.useFastResponder ? this.nodes.fast_responder : this.nodes.plan
    }

    get nodes () {
        return {
            fast_responder: this.fastResponderNode,
            plan: this.planNode,
            execute: this.executeNode,
            verify: this.verifyNode,
        }
    }

    get name () {
        return 'plan-verify'
    }

    get version () {
        return '0.1.0'
    }

    get author () {
        return this._author
    }

    private async loadPlan (harness: Harness, taskId: string): Promise<ExecutionPlan | null> {
        const item = await harness.workspace.get(PLAN_WORKSPACE_KEY, { taskId, includeContent: true })
        if (!item?.content || typeof item.content !== 'object') return null
        return item.content as ExecutionPlan
    }

    private async savePlan (harness: Harness, taskId: string, plan: ExecutionPlan): Promise<void> {
        await harness.workspace.save({
            name: PLAN_WORKSPACE_KEY,
            kind: 'note',
            taskId,
            description: `Execution plan (${plan.steps.length} steps)`,
            content: plan,
        })
    }

    private finishTask (ctx: RunContext, harness: Harness, answer: string, failed = false): void {
        const task = ctx.task ?? ctx.chat.activeTask
        if (task) {
            task.summary = answer
            if (failed) ctx.chat.failTask(task.id)
            else ctx.chat.completeTask(task.id, answer)
        }

        harness.reply(answer)
        ctx.chat.state?.setStatus(AgentStatus.IDLE)
        harness.setNextNode(this.initialNode)
    }

    private sharedContext (ctx: RunContext) {
        const chatHistory = ctx.chat.lastHistoryMessages()
        return {
            ...(ctx.identity ? { agentIdentity: ctx.identity } : {}),
            ...(ctx.productInfo ? { productInfo: ctx.productInfo } : {}),
            ...(ctx.appContext ? { app_context: ctx.appContext } : {}),
            ...(chatHistory?.length ? { chat_history: chatHistory } : {}),
        }
    }

    private async fastResponderNode (ctx: RunContext, harness: Harness): Promise<void> {
        if (harness.executionMode === 'autonomous') {
            harness.setNextNode(this.nodes.plan)
            return
        }

        const result = await fastResponder.run({
            ...ctx.skillParams,
            contextInjection: {
                ...this.sharedContext(ctx),
                ...(ctx.chat.title ? {} : { needs_title: true }),
            },
        })

        updateLanguage(ctx, result.detected_language)
        if (result.title) ctx.chat.setTitle(result.title)

        if (result.can_answer) {
            ctx.chat.state?.setStatus(AgentStatus.IDLE)
            harness.setNextNode(this.initialNode)
            harness.reply(result.answer ?? '')
            return
        }

        const activity = sanitizeActivity(result.activity)
        if (activity) ctx.chat.state?.setCurrentActivity(activity)

        harness.setNextNode(this.nodes.plan)
    }

    private async planNode (ctx: RunContext, harness: Harness): Promise<void> {
        const task = ctx.task ?? ctx.chat.createTask(ctx.currentMessage)
        const catalog = await harness.toolCatalog()

        const result = await plannerSkill.run({
            ...ctx.skillParams,
            callRef: { ...ctx.skillParams.callRef, taskId: task.id },
            tools: catalog.tools,
            contextInjection: {
                ...this.sharedContext(ctx),
                ...catalog.context,
                goal: task.goal,
                max_steps: this.maxSteps,
            },
        })

        updateLanguage(ctx, result.detected_language)
        const activity = sanitizeActivity(result.activity)
        if (activity) ctx.chat.state?.setCurrentActivity(activity)

        if (result.can_answer_directly || !result.steps?.length) {
            this.finishTask(ctx, harness, result.answer?.trim() || 'I could not determine a plan for this request.')
            return
        }

        const steps: PlanStep[] = result.steps.slice(0, this.maxSteps).map((step, index) => ({
            id: step.id || `step_${index + 1}`,
            description: step.description,
            toolHints: step.tool_hints,
            status: 'pending',
        }))

        const plan: ExecutionPlan = {
            goal: task.goal ?? ctx.currentMessage,
            steps,
            currentStepIndex: 0,
            replansUsed: 0,
        }

        await this.savePlan(harness, task.id, plan)
        harness.setNextNode(this.nodes.execute)
    }

    private async executeNode (ctx: RunContext, harness: Harness): Promise<void> {
        const task = ctx.task ?? ctx.chat.activeTask
        if (!task) {
            this.finishTask(ctx, harness, 'No active task to execute.', true)
            return
        }

        const plan = await this.loadPlan(harness, task.id)
        if (!plan || plan.currentStepIndex >= plan.steps.length) {
            harness.setNextNode(this.nodes.verify)
            return
        }

        // Run any approved pending actions first (e.g. after resuming from AWAITING_USER_CONFIRMATION).
        const ready = task.readyActions
        if (ready.length > 0) {
            const blocked = ready.filter(action => harness.requiresApproval(action))
            const runnable = ready.filter(action => !blocked.includes(action))

            if (runnable.length > 0) {
                const completed = await Promise.all(runnable.map(action => harness.runAction(action)))
                const last = completed[completed.length - 1]
                const summary = summarizeAction(last)
                const step = plan.steps[plan.currentStepIndex]
                if (step) {
                    step.status = summary.status
                    step.outcome = summary.outcome
                }
                plan.currentStepIndex++
                await this.savePlan(harness, task.id, plan)
            }

            if (blocked.length > 0) {
                await harness.requestApproval(blocked, { resumeAt: this.nodes.execute })
                return
            }

            harness.setNextNode(plan.currentStepIndex >= plan.steps.length ? this.nodes.verify : this.nodes.execute)
            return
        }

        const step = plan.steps[plan.currentStepIndex]
        const catalog = await harness.toolCatalog()

        const result = await executorSkill.run({
            ...ctx.skillParams,
            callRef: { ...ctx.skillParams.callRef, taskId: task.id, turn: task.nextTurn },
            tools: catalog.tools,
            contextInjection: {
                ...this.sharedContext(ctx),
                ...catalog.context,
                plan,
                current_step: step,
            },
        })

        const activity = sanitizeActivity(result.activity)
        if (activity) ctx.chat.state?.setCurrentActivity(activity)

        if (result.ask_user?.trim()) {
            const autoAnswer = await harness.answerQuestion(result.ask_user)
            if (autoAnswer !== undefined) {
                step.outcome = `User input (automatic): ${autoAnswer}`
                await this.savePlan(harness, task.id, plan)
                harness.setNextNode(this.nodes.execute)
                return
            }

            ctx.chat.state?.setStatus(AgentStatus.AWAITING_USER_INPUT)
            harness.setNextNode(this.nodes.execute)
            harness.reply(result.ask_user)
            return
        }

        if (result.action?.tool) {
            const [action] = task.addTurn(
                {
                    reasoning: result.reasoning,
                    activity,
                    actions: [{ tool: result.action.tool, arguments: result.action.arguments ?? {} }],
                },
                {
                    author: 'plan_verify_executor',
                    declaredTools: catalog.tools.map(tool => tool.name),
                    meta: {
                        skill: executorSkill.name,
                        skillVersion: executorSkill.version,
                        loopVersion: this.version,
                        executionMode: harness.executionMode,
                        costInUsd: result.costInUsd,
                        answerId: ctx.answerId,
                    },
                },
            )

            if (harness.requiresApproval(action)) {
                await harness.requestApproval([action], { resumeAt: this.nodes.execute })
                return
            }

            const executed = await harness.runAction(action)
            const summary = summarizeAction(executed)
            step.status = summary.status
            step.outcome = summary.outcome
        } else {
            step.status = result.step_status === 'blocked' ? 'blocked' : 'done'
            step.outcome = result.observation_summary
        }

        if (result.step_status === 'replan' && plan.replansUsed < this.maxReplans) {
            plan.replansUsed++
            await this.savePlan(harness, task.id, plan)
            harness.setNextNode(this.nodes.plan)
            return
        }

        plan.currentStepIndex++
        await this.savePlan(harness, task.id, plan)

        if (plan.currentStepIndex >= plan.steps.length) {
            if (!this.requireVerification) {
                this.finishTask(ctx, harness, step.outcome || result.observation_summary)
                return
            }
            harness.setNextNode(this.nodes.verify)
            return
        }

        harness.setNextNode(this.nodes.execute)
    }

    private async verifyNode (ctx: RunContext, harness: Harness): Promise<void> {
        const task = ctx.task ?? ctx.chat.activeTask
        if (!task) {
            this.finishTask(ctx, harness, 'No active task to verify.', true)
            return
        }

        const plan = await this.loadPlan(harness, task.id)
        if (!plan) {
            this.finishTask(ctx, harness, 'Execution plan could not be loaded.', true)
            return
        }

        const result = await verifierSkill.run({
            ...ctx.skillParams,
            callRef: { ...ctx.skillParams.callRef, taskId: task.id },
            contextInjection: {
                ...this.sharedContext(ctx),
                goal: plan.goal,
                plan,
            },
        })

        updateLanguage(ctx, result.detected_language)

        if (!result.complete && result.missing_step?.trim() && plan.replansUsed < this.maxReplans && plan.steps.length < this.maxSteps) {
            plan.replansUsed++
            plan.steps.push({
                id: `step_${plan.steps.length + 1}`,
                description: result.missing_step.trim(),
                status: 'pending',
            })
            await this.savePlan(harness, task.id, plan)
            harness.setNextNode(this.nodes.execute)
            return
        }

        plan.verified = result.complete
        await this.savePlan(harness, task.id, plan)
        this.finishTask(ctx, harness, result.answer, !result.complete)
    }
}

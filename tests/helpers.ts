import { AgentStatus, type Harness, type RunContext } from 'openloops/core'
import { AgentAction, AgentTask } from 'openloops/tasks'

export interface FakeLoopEnv {
    ctx: RunContext
    harness: Harness
    replies: string[]
    nextNodes: Array<string | Function | undefined>
    approvalsRequested: AgentAction[][]
    executedActions: AgentAction[]
    completedTasks: Array<{ id: string; summary?: string }>
    failedTasks: string[]
    workspaceStore: Map<string, any>
    setStatusCalls: AgentStatus[]
    setLanguageCalls: string[]
    setTitleCalls: string[]
    autoAnswer: string | undefined
}

export function createFakeLoopEnv (options: {
    message?: string
    executionMode?: 'interactive' | 'autonomous'
    requiresApproval?: (action: AgentAction) => boolean
    runAction?: (action: AgentAction) => Promise<AgentAction>
    autoAnswer?: string
} = {}): FakeLoopEnv {
    const workspaceStore = new Map<string, any>()
    const replies: string[] = []
    const nextNodes: Array<string | Function | undefined> = []
    const approvalsRequested: AgentAction[][] = []
    const executedActions: AgentAction[] = []
    const completedTasks: Array<{ id: string; summary?: string }> = []
    const failedTasks: string[] = []
    const setStatusCalls: AgentStatus[] = []
    const setLanguageCalls: string[] = []
    const setTitleCalls: string[] = []

    const task = AgentTask.fromJSON({
        _id: '507f1f77bcf86cd799439011',
        goal: options.message ?? 'Test goal',
        turns: [],
    })

    const chat: any = {
        _id: '507f1f77bcf86cd799439010',
        title: undefined,
        activeTask: task,
        state: {
            status: AgentStatus.PROCESSING,
            setStatus: (status: AgentStatus) => {
                chat.state.status = status
                setStatusCalls.push(status)
            },
            setLanguage: (lang: string) => {
                setLanguageCalls.push(lang)
            },
            setCurrentActivity: jest.fn(),
        },
        setTitle: (title: string) => {
            chat.title = title
            setTitleCalls.push(title)
        },
        createTask: (goal: string) => {
            const created = AgentTask.fromJSON({
                _id: '507f1f77bcf86cd799439011',
                goal,
                turns: [],
            })
            chat.activeTask = created
            return created
        },
        completeTask: (id: string, summary?: string) => {
            completedTasks.push({ id, summary })
        },
        failTask: (id: string) => {
            failedTasks.push(id)
        },
        lastHistoryMessages: () => [],
        addTrace: jest.fn(),
    }

    const ctx = {
        chat,
        task,
        actor: { userId: '507f1f77bcf86cd799439001' } as any,
        currentMessage: options.message ?? 'Test goal',
        answerId: '507f1f77bcf86cd799439022',
        tools: [],
        baseParams: {
            actor: { userId: '507f1f77bcf86cd799439001' } as any,
            sessionId: '507f1f77bcf86cd799439010',
            answerId: '507f1f77bcf86cd799439022',
        },
        skillParams: {
            sessionId: '507f1f77bcf86cd799439010',
            answerId: '507f1f77bcf86cd799439022',
            userMessage: options.message ?? 'Test goal',
            actor: { userId: '507f1f77bcf86cd799439001' } as any,
            chat,
            callRef: { iteration: 1, taskId: task.id },
        },
        logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } as any,
    } as unknown as RunContext

    const env: FakeLoopEnv = {
        ctx,
        harness: undefined as unknown as Harness,
        replies,
        nextNodes,
        approvalsRequested,
        executedActions,
        completedTasks,
        failedTasks,
        workspaceStore,
        setStatusCalls,
        setLanguageCalls,
        setTitleCalls,
        autoAnswer: options.autoAnswer,
    }

    env.harness = {
        executionMode: options.executionMode ?? 'interactive',
        answerQuestion: async () => env.autoAnswer,
        ensureTools: async () => [],
        searchTools: async () => [],
        toolCatalog: async () => ({ tools: [], context: {} }) as any,
        workspace: {
            save: async input => {
                workspaceStore.set(`${input.taskId ?? ''}:${input.name}`, input)
                return input as any
            },
            get: async (name, opts) => workspaceStore.get(`${opts?.taskId ?? ''}:${name}`) ?? null,
            list: async () => Array.from(workspaceStore.values()),
            search: async () => Array.from(workspaceStore.values()),
            remove: async (name, opts) => (workspaceStore.delete(`${opts?.taskId ?? ''}:${name}`) ? 1 : 0),
        },
        runAction: async action => {
            executedActions.push(action)
            if (options.runAction) return options.runAction(action)
            action.markCompleted({ result: 'ok' })
            return action
        },
        requiresApproval: action => options.requiresApproval ? options.requiresApproval(action) : false,
        requestApproval: async actions => {
            approvalsRequested.push(actions)
            chat.state.setStatus(AgentStatus.AWAITING_USER_CONFIRMATION)
        },
        reply: content => {
            replies.push(content)
        },
        setNextNode: node => {
            nextNodes.push(node)
        },
    }

    return env
}

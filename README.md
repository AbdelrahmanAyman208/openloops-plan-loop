# openloops-plan-loop

[![npm version](https://img.shields.io/npm/v/openloops-plan-loop)](https://www.npmjs.com/package/openloops-plan-loop)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

A **Plan → Execute → Verify** [`AgentLoop`](https://github.com/jbarcosdev/openloops) implementation for the `openloops` AI agent harness.

Instead of a single reasoning loop, `PlanVerifyLoop` separates planning, step-by-step execution, and final verification across typed `Skill`s while delegating persistence, tool validation, grounding, workspace storage, and destructive-tool approvals to the `openloops` harness.

## How it works

```mermaid
flowchart TD
    Start["User Message"] --> Fast["fast_responder (optional)"]
    Fast -->|"can_answer: true"| ReplyDirect["Reply -> IDLE"]
    Fast -->|"can_answer: false"| Plan["plan (plannerSkill)"]
    Plan -->|"Steps saved to harness.workspace"| Execute["execute (executorSkill)"]
    Execute -->|"requiresApproval"| Confirm["requestApproval -> AWAITING_USER_CONFIRMATION"]
    Confirm -->|"User confirms"| Execute
    Execute -->|"All steps done"| Verify["verify (verifierSkill)"]
    Verify -->|"Verified"| Done["completeTask + Reply -> IDLE"]
```

## Installation

```bash
npm install openloops-plan-loop openloops nanosaas
```

Requires Node.js `>=22.0.0`, `openloops@^0.27.0`, and `nanosaas@^0.15.0`.

## Usage

```typescript
import { Agent } from 'openloops/core'
import { Tool, type BaseParams } from 'openloops/tools'
import { Actor, configure } from 'nanosaas/common'
import { PlanVerifyLoop } from 'openloops-plan-loop'

configure({ appName: 'openloops' })

const lookupOrderTool = new Tool({
    name: 'lookup_order',
    description: 'Look up an order by ID',
    destructive: false,
    parameters: {
        type: 'object',
        properties: { orderId: { type: 'string', description: 'Order ID' } },
        required: ['orderId'],
    },
    handler: async (params: BaseParams & { orderId: string }) => {
        return { data: { orderId: params.orderId, status: 'shipped' } }
    },
})

const agent = new Agent({
    loop: new PlanVerifyLoop({
        maxSteps: 6,
        maxReplans: 1,
        useFastResponder: true,
        requireVerification: true,
    }),
    tools: [lookupOrderTool],
})

const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })
const result = await agent.run({
    input: { message: 'Check the status of order 4521' },
    actor,
})
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `maxSteps` | `6` | Maximum number of plan steps executed per task. |
| `maxReplans` | `1` | Maximum bounded recovery replans from executor or verifier. |
| `useFastResponder` | `true` | Uses `openloops/loops`'s `fastResponder` for direct conversation before planning. Automatically skipped in `autonomous` mode. |
| `requireVerification` | `true` | Runs `verifierSkill` after all steps complete to validate outcomes against the goal. |
| `author` | `{ name, email }` | Optional `Author` metadata recorded on the loop. |

## Exported Skills & Types

- `PlanVerifyLoop` — `AgentLoop` implementation (`name: 'plan-verify'`, `version: '0.1.0'`)
- `plannerSkill`, `executorSkill`, `verifierSkill` — typed `Skill` instances from `openloops/skills`
- `PlanVerifyLoopOptions`, `ExecutionPlan`, `PlanStep`, `PlanStepStatus`

## Development

```bash
npm test
npm run typecheck
npm run build
```

## License

Apache-2.0

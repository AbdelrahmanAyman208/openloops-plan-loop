import { Agent } from 'openloops/core'
import { Tool, type BaseParams } from 'openloops/tools'
import { Actor, Logger, configure } from 'nanosaas/common'
import { PlanVerifyLoop } from '../src'

const getWeatherTool = new Tool({
    name: 'get_weather',
    description: 'Get current weather for a city',
    destructive: false,
    parameters: {
        type: 'object',
        properties: { city: { type: 'string', description: 'City name' } },
        required: ['city'],
    },
    handler: async (params: BaseParams & { city: string }) => {
        return { data: { city: params.city, tempC: 22, condition: 'Clear' } }
    },
})

async function main () {
    configure({ appName: 'openloops' })
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const agent = new Agent({
        loop: new PlanVerifyLoop({ maxSteps: 4, requireVerification: true }),
        tools: [getWeatherTool],
    })

    const result = await agent.run({
        input: { message: 'What is the weather in Quito right now?' },
        actor,
    })

    logger.info(result.data?.lastAnswer, '[PlanVerifyLoop] Result')
}

main()

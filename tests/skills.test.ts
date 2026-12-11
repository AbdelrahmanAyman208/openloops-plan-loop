import { executorSkill, plannerSkill, verifierSkill } from '../src'

describe('exported skills', () => {
    it('defines distinct names, versions, and JSON output contracts', () => {
        expect(plannerSkill.name).toBe('plan_verify_planner')
        expect(executorSkill.name).toBe('plan_verify_executor')
        expect(verifierSkill.name).toBe('plan_verify_verifier')

        for (const skill of [plannerSkill, executorSkill, verifierSkill]) {
            expect(skill.version).toBe('0.1.0')
            expect(skill.systemInstructions?.instruction_set?.response_schema).toBeDefined()
        }
    })
})

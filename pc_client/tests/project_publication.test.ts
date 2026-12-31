import { expect, it } from 'vitest'
import { submitForm } from '../src/main/project/project_task'
import type { TeamClient } from '../src/main/project/team_client'

const bridge={bridgeUrl:'',keyFile:'',connector:{id:'cloud',revision:3}}
const record={id:'t',plan:'p',title:'输入'}
const binding={action:'Change',kind:'Task',collection:'tasks'}
function fixture(title:string, enabled=true) {
  const calls:any[]=[]
  const client={request:async (b:any)=>{
    calls.push(b)
    if (b.tool==='list_actions') return {result:{version:'v',actions:{Change:'修改'},
      guide:{model:'delivery',contracts:[{...binding,form:'update_task'}],bindings:enabled?{update_task:binding}:{}}}}
    if (b.tool==='preview_action') return {result:{version:'v',committed:false,previewId:'r',
      changes:[{id:'t',kind:'Task',before:{rev:2},after:{...record,title}}]}}
    if (b.tool==='execute_action') throw Error('模拟提交后断网')
    if (b.tool==='get_receipt') return {result:{status:'committed',receipt:'r',changes:[{kind:'Task',id:'t'}]}}
    throw Error('未知调用')
  }} as unknown as TeamClient
  return {calls,save:()=>submitForm(client,'project','save_task',record,2,()=>true,bridge)}
}
it('云端修订、项目、会话保持一致，提交超时只查回执', async()=>{
  const {calls,save}=fixture('输入')
  await expect(save()).resolves.toEqual({id:'t'})
  expect(calls.map(c=>c.tool)).toEqual(['list_actions','preview_action','execute_action','get_receipt'])
  expect(calls.every(c=>c.op==='project_mcp'&&c.connector==='cloud'&&c.revision===3&&c.thread===calls[0].thread)).toBe(true)
  expect(calls[1].input.tasks[0].rev).toBe(2)
})
it('动作撤销或服务返回意外差异时停止，不降级为直接写入',async()=>{
  for(const f of [fixture('被替换'),fixture('输入',false)]){
    await expect(f.save()).rejects.toThrow()
    expect(f.calls.some(c=>c.tool==='execute_action')).toBe(false)
  }
})

import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, List, ListFilter, ListTree, Search, SlidersHorizontal, X } from 'lucide-react'
import { TaskMenu } from './TaskFields'
import { categories, filters, grouping, inScope, layout, periods, scopes, type Activity, type ActivityView } from './activityFeed'

type Props = {
  view: ActivityView
  rows: Activity[]
  filtered: Activity[]
  change: (patch: Partial<ActivityView>) => void
}

export function ActivityToolbar({view,rows,filtered,change}:Props) {
  const {scope,query,list,oldest,group,overview,density} = view
  const actors = new Map(rows.flatMap(row => row.actor ? [[row.actor,row.by] as const] : []))
  const fields = [
    {key:'period',label:'时间范围',options:new Map(periods.map(p => [p,p] as [string,string]))},
    {key:'kind',label:'动态类型',options:new Map(Object.entries(categories))},
    {key:'actor',label:'操作人',options:actors},
  ] as const
  const active = fields.filter(f => view[f.key])
  const Sort = oldest ? ArrowUpNarrowWide : ArrowDownWideNarrow
  const View = list ? ListTree : List
  const switchLabel = list ? '时间线' : '列表'
  return <>
    <header className="tasks-toolbar">
      <div className="tasks-scopes" role="group" aria-label="筛选动态">
        {scopes.map(label => {
          const count = filtered.filter(r => inScope(r,label)).length
          return <button key={label} aria-pressed={scope === label} onClick={() => change({scope:label})}>
            {label}<small data-late={label === '异常记录' && count > 0}>{count}</small>
          </button>
        })}
      </div>
      <div className="tasks-actions">
        <label className="task-find"><Search size={15}/>
          <input type="search" aria-label="搜索动态" placeholder="搜索动态" value={query}
            onChange={e => change({query:e.target.value})}/>
        </label>
        <TaskMenu label="筛选" active={!!active.length}
          trigger={<><ListFilter size={16}/><span>筛选</span>{!!active.length && <small>{active.length}</small>}</>}>
          {close => <div className="task-filters-menu">
            <strong>筛选动态</strong>
            {fields.map(({key,label,options}) => <label key={key}>{label}
              <select value={view[key]} aria-label={'按' + label + '筛选'} onChange={e => change({
                [key]:e.target.value, ...(key === 'kind' && e.target.value && {scope:'全部动态'}),
              })}>
                <option value="">全部</option>
                {[...options].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>)}
            <footer><button onClick={() => change({...filters,query})}>清除条件</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
        <TaskMenu label="排序" active={oldest} trigger={<><Sort size={16}/><span>排序</span></>}>
          {close => [false,true].map(value => <button className="task-option" key={String(value)} aria-pressed={value === oldest}
            onClick={() => { change({oldest:value}); close() }}>
            {value ? '最早在前' : '最新在前'}{value === oldest && <Check size={14}/>}
          </button>)}
        </TaskMenu>
        <button aria-label={'切换到'+switchLabel} title={'切换到'+switchLabel+' (V)'} onClick={() => change({list:!list})}>
          <View size={16}/><span>{switchLabel}</span>
        </button>
        <TaskMenu label="视图" active={group !== 'day' || density !== '标准' || !overview}
          trigger={<><SlidersHorizontal size={16}/><span>视图</span></>}>
          {close => <div className="task-layout-menu">
            <label>动态分组<select aria-label="动态分组" value={group}
              onChange={e => change({group:e.target.value as ActivityView['group']})}>
              {Object.entries(grouping).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <div className="task-ranks">{['紧凑','标准','摘要'].map(d => <button key={d} aria-pressed={density === d}
              onClick={() => change({density:d})}>{d}</button>)}</div>
            <div className="task-col-pref">
              <label><input type="checkbox" checked={overview} onChange={e => change({overview:e.target.checked})}/>显示进度与待办</label>
            </div>
            <footer><button onClick={() => change(layout)}>恢复默认布局</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
      </div>
    </header>
    {!!active.length && <div className="task-chips">
      {active.map(({key,label,options}) => <button key={key} onClick={() => change({[key]:''})}>
        <span>{label} · {options.get(view[key]) ?? '已不可用'}</span><X size={13}/>
      </button>)}
      <button onClick={() => change(filters)}>清除全部</button>
    </div>}
  </>
}

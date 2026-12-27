import {readBody} from './web-http.mjs';

const pick = ({provider,model,reasoningEffort}={}) => ({provider,model,reasoningEffort});
const same = (a,b) => a && b && a.provider===b.provider && a.model===b.model &&
  a.reasoningEffort===b.reasoningEffort;

// DSH 0.2 和 0.3 的 session.selectModel 会同时保存全局默认。
// 只调用同一控制器的会话级操作，缺少能力时禁止回落到全局切换。
export async function handleChatModel({req,res,hub,binding,current,panel,sendJson}) {
  const fail=(status,error)=>{sendJson(res,status,{ok:false,error});return true;};
  const ok=data=>{sendJson(res,200,{ok:true,...data});return true;};
  const stale=()=>fail(409,'绑定或模型已变化，请重新读取');
  let stage='宿主会话服务尚未就绪';
  const unavailable=()=>fail(503,stage);
  const write=req.method==='POST';
  if(!panel || (write && hub.readOnly)) return fail(403,'当前权限不允许此操作');
  if(!write && req.method!=='GET') return fail(405,'请求方式不支持');
  const id=current.chatSessionId;
  if(!id || !current.grant) return stale();
  try {
    const host=hub.modelHost?.();
    const controller=host?.sessionController;
    const local=controller?.agents;
    if(!local?.serializeImageAdmission || !host.llm?.resolveCallConfig) return unavailable();
    const agent=host.agents.get(id);
    if(!agent) return fail(409,'请先在 DSH 打开已绑定的会话，再重新读取');
    const allowed=binding.authorize(agent);
    const valid=()=>allowed?.(agent) && hub.modelHost()===host && host.agents.get(id)===agent &&
      binding.read().grant===current.grant && !host.workspaceRegistry.archivedSessionIds.includes(id);
    if(!valid()) return stale();
    const body=write?await readBody(req,4096).catch(()=>null):null;
    if(write && (body?.revision!==current.revision || body.sessionId!==id || !valid())) return stale();
    const modern=typeof agent.model?.current==='function' && typeof agent.model?.select==='function';
    if(!modern && (!local.selectForNextRequest || !local.selectionFor))
      return fail(503,'当前宿主缺少单会话模型选择接口');
    stage='读取 DSH 模型目录失败，请检查提供方设置';
    const models=host.get?.('modelController');
    const catalog=await (models?.catalog ? models.catalog() : controller.modelCatalog());
    if(!valid()) return stale();
    const options=catalog.groups.flatMap(g=>g.models.map(m=>({
      provider:g.id,providerName:g.name,model:m.id,name:m.name,
      efforts:(m.reasoning?.efforts??[]).map(({id,name})=>({id,name}))
    })));
    stage='无法读取已绑定会话的当前模型';
    const selection=()=>pick(modern ? agent.model.current() : local.selectionFor(agent).current);
    const result=()=>ok({options,selected:selection(),sessionId:id,revision:current.revision,readOnly:!!hub.readOnly});
    if(!write) return result();
    const choice=options.find(m=>m.provider===body.provider && m.model===body.model);
    if(!choice || (body.reasoningEffort!==undefined && !choice.efforts.some(e=>e.id===body.reasoningEffort)))
      return fail(400,'模型或思考强度不可用');
    return await local.serializeImageAdmission(agent,async()=>{
      if(!valid() || !same(selection(),body.expected)) return stale();
      stage='DSH 未能验证模型或思考强度，请刷新模型';
      const resolved=pick(await host.llm.resolveCallConfig(pick(body)));
      if(resolved.provider!==choice.provider || resolved.model!==choice.model ||
         (body.reasoningEffort!==undefined && resolved.reasoningEffort!==body.reasoningEffort)) return unavailable();
      if(!valid() || !same(selection(),body.expected)) return stale();
      if(agent.status!=='idle' || agent.inbox?.hasPending!==false)
        return fail(409,'会话正在处理消息，请等本轮结束后再切换');
      const next=modern?pick(body):resolved;
      if(!same(selection(),next)) {
        stage='DSH 未能保存会话模型，请刷新后重试';
        // 0.3 由 Agent 记录用户选择。自动档保持未指定，后续由适配器解析。
        if(next.reasoningEffort===undefined) delete next.reasoningEffort;
        if(modern) agent.model.select(next);
        else local.selectForNextRequest(agent,next);
      }
      return result();
    });
  } catch { return unavailable(); }
}

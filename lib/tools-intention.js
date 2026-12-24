export function registerIntentionTool(tool, f, trace) {
  tool({
    name:'dfy_intention',
    description:'聊天里碰到自己还想琢磨的问题、创作灵感或反复想起的事，可以用 spark 留一个短标题 title，供以后独处时选择。不要把对方的爱好、任务或隐私当成自己的兴趣。明确想持续探索某个方向时才填 interest，可用原题补关联。已有计划用 propose 写 title、purpose、nextStep。self 看自己的兴趣与近期独处概况（仅供自己了解，不代表允许外传），list 看未完成念头，recall 用 query 查允许分享的片段。念头不等于做过，不必每轮记录。仅在本次主动机会给出 ticket 时用 consider 查看想分享的经历。用返回的 entryId 标记 shared（确认 QQ 已成功发出后）、later（带 hours 延期）或 dismiss（不再主动提）。',
    parameters:{
      action:{type:'string',enum:['spark','propose','self','list','recall','consider','later','shared','dismiss']},
      ticket:{type:'string',maxLength:36},entryId:{type:'string',maxLength:80},hours:{type:'integer',enum:[4,12,24,72]},
      title:{type:'string',maxLength:60},purpose:{type:'string',maxLength:160},
      nextStep:{type:'string',maxLength:120},interest:{type:'string',maxLength:40},
      query:{type:'string',minLength:2,maxLength:80},
    },
    async execute(args){
      try {
        const action=args.action??'list';
        const value=f.autonomy.chat({...args,action});
        if(action==='self') return {message:value||'暂无自己的近况记录'};
        if(action==='spark'||action==='propose'){
          trace?.('decision',{action,result:value.created||value.linked?'ok':'skipped',
            created:value.created,linked:!!value.linked,interestCreated:value.interestCreated});
        }
        return {message:value?JSON.stringify(value):'没有可分享的相关片段'};
      } catch {return {ok:false,message:'请检查操作、内容和念头上限。'};}
    },
  });

}

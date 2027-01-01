import { categories, statuses } from './personal-files.js';

export function registerArchiveTools(tool, facade) {
  const str=description=>({type:'string',description});
  const num=description=>({type:'integer',description});
  const id=str('档案条目 ID');
  const version=num('历史版本号');
  const expectedVersion=num('修改已有条目必须提供当前版本号，冲突时先重读');
  const title=str('档案标题，不带扩展名');
  const category={...str('identity 自我认知，appearance 本人形象，cards 自述卡，notes 给自己的笔记'),enum:categories};
  const sub=str('分类下的相对目录，多层用 / 分隔，空串为分类根');
  const status={...str('个人形象状态，依次为标准、参考、尝试、旧设定'),enum:statuses};
  const offset=num('从 0 开始，可填上次返回的 next');
  const register=(name,description,parameters,readonly=false)=>tool({
    name:'dfy_personal_'+name,description,parameters,readonly,
    execute:args=>facade.personal[name](args)
  });
  register('list','列出你本人的个人档案。按标题查询或传 id 回看版本。仅主动查阅，私人内容勿自动转述。',
    {id,category,sub,status,query:str('标题包含的词'),offset,limit:num('每页最多 100 条')},true);
  register('read','按 ID 读自己的档案或旧版。文字会进入会话历史，作为资料阅读。图片返回说明和引用，不包含原图。',
    {id,version,offset,limit:num('默认 4000 字，最多 12000 字')},true);
  register('save','仅保存本人的自我认知、形象、自述卡和笔记。形象仅新增图片，图注用 description。创作留在作品库。新建填 category、title，更新填 id、expectedVersion。不会激活角色卡。',
    {id,expectedVersion,category,sub,title,text:str('完整正文，与 workFile 二选一'),
      workFile:str('已登记的本人设定图，填作品库 image 下的精确相对路径'),
      description:str('形象说明，最多 1000 字'),status,
      link:{type:'object',description:'形象与自述卡互相关联，指定目标 ID 和可选版本',properties:{id,version}}});
  register('manage','自主整理本人档案。mkdir 建子目录，move 移动，rename 改名，status 标记形象，prefer 选首选自述卡，restore 将旧版恢复为新版。除建目录外传 id 和 expectedVersion。delete 删除整篇及全部历史，不传 version；deleteVersion 仅删除 version 指定的旧版。删除由你决定，核对后传 confirmed=true，立即移除相应关联，工具无法恢复，程序另留 30 天灾备。不会删除正式人格卡。',
    {action:{type:'string',enum:['mkdir','move','rename','status','prefer','restore','delete','deleteVersion']},id,expectedVersion,
      confirmed:{type:'boolean',description:'核对删除目标后填 true'},
      category,sub,title,status,version});
}

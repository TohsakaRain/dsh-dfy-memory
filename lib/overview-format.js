// 总览渲染共用的小工具：所有来自数据的文字都经过同样的单行与 Markdown 转义。
export function cleanText(value){
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim();
}
export function escapeMarkdown(value){
  return cleanText(value)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/([\\`*_|\[\]()#])/g,'\\$1')
    .replace(/:(?=\/\/)/g,'&#58;');
}
export function anchoredHeading(id,title){
  return `## <a id="${id}"></a>${title}`;
}
export const TOP_ANCHOR = '<a id="top"></a>';

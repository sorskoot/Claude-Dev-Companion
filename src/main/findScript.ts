// Injected into HTML previews served over cdc:// so the app can search inside the sandboxed iframe
// (the iframe has an opaque origin, so the host cannot touch its DOM). The page talks to its parent via postMessage.
// It only runs when the preview has scripts enabled.
export const FIND_SCRIPT = `<script>(function(){
if(window.parent===window||!window.CSS||!CSS.highlights)return;
var st=document.createElement('style');
st.textContent='::highlight(find){background:#ffd54a;color:#000}::highlight(find-current){background:#ff8a1f;color:#000}';
document.head.appendChild(st);
var ranges=[],idx=0,SKIP={SCRIPT:1,STYLE:1,NOSCRIPT:1,TEXTAREA:1};
function collect(q){
 var out=[];if(!q)return out;
 var nodes=[],starts=[],text='';
 var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:function(n){
  for(var p=n.parentElement;p&&p!==document.body;p=p.parentElement)if(SKIP[p.tagName])return NodeFilter.FILTER_REJECT;
  return NodeFilter.FILTER_ACCEPT}});
 for(var n=w.nextNode();n;n=w.nextNode()){nodes.push(n);starts.push(text.length);text+=n.data}
 var hay=text.toLowerCase(),nd=q.toLowerCase();
 if(hay.length!==text.length)return out;
 function loc(o){var lo=0,hi=starts.length-1;while(lo<hi){var m=(lo+hi+1)>>1;if(starts[m]<=o)lo=m;else hi=m-1}return[nodes[lo],o-starts[lo]]}
 for(var i=hay.indexOf(nd);i!==-1&&out.length<5000;i=hay.indexOf(nd,i+nd.length)){
  var s=loc(i),e=loc(i+nd.length-1),r=document.createRange();
  r.setStart(s[0],s[1]);r.setEnd(e[0],e[1]+1);out.push(r)}
 return out}
function paint(){
 CSS.highlights.set('find',new Highlight(...ranges));
 if(ranges[idx])CSS.highlights.set('find-current',new Highlight(ranges[idx]));else CSS.highlights.delete('find-current')}
function reveal(){paint();var r=ranges[idx];if(r&&r.startContainer.parentElement)r.startContainer.parentElement.scrollIntoView({block:'center'})}
function report(){parent.postMessage({cdcFind:'result',count:ranges.length,index:idx},'*')}
addEventListener('message',function(ev){
 if(ev.source!==parent||!ev.data||!ev.data.cdcFind)return;
 var d=ev.data;
 if(d.cdcFind==='query'){ranges=collect(d.query);idx=0;if(d.keep)idx=Math.min(d.index||0,Math.max(ranges.length-1,0));reveal();report()}
 else if(d.cdcFind==='step'){if(ranges.length){idx=(idx+d.dir+ranges.length)%ranges.length;reveal()}report()}
 else if(d.cdcFind==='clear'){ranges=[];CSS.highlights.delete('find');CSS.highlights.delete('find-current')}
});
addEventListener('keydown',function(ev){
 if((ev.ctrlKey||ev.metaKey)&&!ev.shiftKey&&!ev.altKey&&ev.key.toLowerCase()==='f'){ev.preventDefault();parent.postMessage({cdcFind:'open'},'*')}
 else if(ev.key==='Escape'&&ranges.length){parent.postMessage({cdcFind:'close'},'*')}
});
parent.postMessage({cdcFind:'ready'},'*');
})();</script>`

/** Add the find script just before </body> (or at the end when the page has none). */
export function injectFindScript(html: string): string {
  const i = html.search(/<\/body\s*>/i)
  return i === -1 ? html + FIND_SCRIPT : html.slice(0, i) + FIND_SCRIPT + html.slice(i)
}

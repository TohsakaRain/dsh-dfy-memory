// Contentless FTS stores only token postings. Source validation, snippet offsets,
// ranking and summary coverage remain with the archive and search tool.
const token=c=>c.codePointAt(0).toString(16);
function encode(text,kind){
  const tokens=new Set();
  let prev;
  for(const c of kind==='raw'?text.toLowerCase():text){
    const code=token(c);
    tokens.add('u'+code);
    if(kind==='raw' && prev) tokens.add('b'+prev+'x'+code);
    prev=code;
  }
  return [...tokens].join(' ');
}

function expression(kind,terms){
  if(!terms.length || terms.length>64) return null;
  // Each matching phrase must contain all its adjacent pairs. Never interpolate
  // user syntax into MATCH. Summary matches may contain only a subset of chars.
  return terms.map(term=>{
    const chars=Array.from(kind==='raw'?term.toLowerCase():term).slice(0,9).map(token);
    if(chars.length===1) return 'u'+chars[0];
    return '('+chars.slice(1).map((c,i)=>'b'+chars[i]+'x'+c).join(' AND ')+')';
  }).join(' OR ');
}

export function discardSearchDay(db,scope,day){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat_search_docs'").get()) return;
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat_search'").get())
    db.prepare('DELETE FROM chat_search WHERE rowid IN (SELECT id FROM chat_search_docs WHERE scope=? AND day=?)').run(scope,day);
  db.prepare('DELETE FROM chat_search_docs WHERE scope=? AND day=?').run(scope,day);
}

export function createSearchStore(db,scope,active,readOnly){
  let ready=false,closed=false,timer;
  function init(){
    if(closed || !active()) return false;
    if(!ready){
      if(readOnly) return false;
      db.exec('BEGIN IMMEDIATE');
      try{
        const existing=db.prepare("SELECT 1 FROM sqlite_master WHERE name='chat_search'").get();
        db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS chat_search USING fts5(tokens, content='', contentless_delete=1, detail=none);
          CREATE TABLE IF NOT EXISTS chat_search_docs(
            id INTEGER PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL,
            version TEXT NOT NULL, UNIQUE(scope,kind,day));`);
        // A rebuilt empty virtual table cannot reuse old completeness markers.
        if(!existing) db.exec('DELETE FROM chat_search_docs');
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      ready=true;
    }
    return true;
  }
  function versions(){
    return new Map(db.prepare('SELECT kind,day,version FROM chat_search_docs WHERE scope=?').all(scope)
      .map(row=>[row.kind+row.day,row.version]));
  }
  function candidates(kind,terms,docs){
    try{
      const query=expression(kind,terms);
      if(!query || !init()) return null;
      const hits=new Set(db.prepare(`SELECT d.day FROM chat_search JOIN chat_search_docs d ON d.id=chat_search.rowid
        WHERE chat_search MATCH ? AND d.scope=? AND d.kind=?`).all(query,scope,kind).map(r=>r.day));
      const stored=versions();
      // New, changed and not-yet-indexed documents always take the scan path.
      for(const doc of docs) if(doc.kind===kind && stored.get(kind+doc.day)!==doc.version) hits.add(doc.day);
      return active()?hits:new Set();
    }catch{return null;}
  }

  let queue=[],refresh=true;
  function batch(catalog,read){
    if(!init()) return 0;
    if(!queue.length && refresh){
      const stored=versions();
      queue=catalog().filter(d=>stored.get(d.kind+d.day)!==d.version);
      refresh=false;
    }
    const rows=[];
    const until=performance.now()+12;
    while(queue.length && rows.length<16){
      const doc=queue.pop();
      const text=read(doc.day,doc.kind);
      if(text) rows.push({...doc,tokens:encode(text,doc.kind)});
      if(performance.now()>=until) break;
    }
    if(!rows.length || !active()) return 0;
    db.exec('BEGIN IMMEDIATE');
    try{
      const upsert=db.prepare(`INSERT INTO chat_search_docs(scope,kind,day,version) VALUES(?,?,?,?)
        ON CONFLICT(scope,kind,day) DO UPDATE SET version=excluded.version RETURNING id`);
      const put=db.prepare('INSERT OR REPLACE INTO chat_search(rowid,tokens) VALUES(?,?)');
      for(const {day,kind,version,tokens} of rows){
        const {id}=upsert.get(scope,kind,day,version);
        put.run(id,tokens);
      }
      if(!active()) throw Error('revoked');
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return rows.length;
  }
  function schedule(catalog,read,enabled){
    if(closed || readOnly) return;
    refresh=true;
    if(timer) return;
    function step(){
      timer=null;
      try{
        if(closed || !active() || !enabled()) return;
        batch(catalog,read);
        if(queue.length || refresh) timer=setTimeout(step,30).unref();
      }catch{queue=[];refresh=true;} // FTS unavailable or writer busy: scan until the next maintenance pass.
    }
    timer=setTimeout(step,250).unref();
  }
  function close(){closed=true;clearTimeout(timer);queue=[];}
  return {schedule,batch,candidates,close};
}

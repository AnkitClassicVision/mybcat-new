(() => {
  const get=id=>document.getElementById('ob-'+id);
  const query=get('find'), topic=get('topic'), tx=get('tx'), more=get('more'), clear=get('clear');
  if(query){
    const rows=[...document.querySelectorAll('.ob-row')];
    const normalize=text=>text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').trim();
    let limit=12;
    function update(){
      const term=normalize(query.value);
      let matches=0;
      for(const row of rows){
        const visible=(!term || normalize(row.textContent).includes(term)) &&
          (!topic.value || row.dataset.topic===topic.value) && (!tx.checked || row.dataset.tx==='1');
        row.hidden=!visible||++matches>limit;
      }
      clear.hidden=!(term||topic.value||tx.checked);
      get('count').textContent=matches?'Showing '+Math.min(limit,matches)+' of '+matches+' results':'No matches. Try a shorter name or clear the filters.';
      more.hidden=limit>=matches;
    }
    for(const input of [query,topic,tx])input.addEventListener('input',()=>{limit=12;update()});
    more.onclick=()=>{const next=rows.find(r=>r.hidden&&(!query.value||normalize(r.textContent).includes(normalize(query.value)))&&(!topic.value||r.dataset.topic===topic.value)&&(!tx.checked||r.dataset.tx==='1'));limit+=12;update();next?.querySelector('a')?.focus()};
    clear.onclick=()=>{query.value=topic.value='';tx.checked=false;limit=12;update();query.focus()};
    update();
  }
  function openText(){
    const details=document.querySelector('#transcript details');
    if(location.hash==='#transcript' && details) details.open=true;
  }
  openText();
  window.addEventListener('hashchange',openText);
  document.querySelectorAll('a[href$="#transcript"]').forEach(a=>a.addEventListener('click',()=>{
    const details=document.querySelector('#transcript details');
    if(details)details.open=true;
  }));
  function track(name,id){
    if(navigator.globalPrivacyControl||navigator.doNotTrack==='1')return;
    const props={episode:Number(id)};
    try{window.MyBCATLeadSource?.push('mybcat_'+name,props)}catch{ /* Optional analytics. */ }
    try{window.posthog?.capture(name,props)}catch{ /* Optional analytics. */ }
    document.dispatchEvent(new CustomEvent('mybcat:interaction',{detail:{event:name,...props}}));
  }
  document.querySelectorAll('audio[data-episode]').forEach(a=>{
    a.addEventListener('playing',()=>track('podcast_play',a.dataset.episode),{once:true});
    a.addEventListener('ended',()=>track('podcast_finished',a.dataset.episode),{once:true});
  });
  document.querySelectorAll('[data-ob-cta]').forEach(a=>a.addEventListener('click',()=>track('podcast_cta',a.dataset.obCta)));
})();

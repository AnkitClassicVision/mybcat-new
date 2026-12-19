// Render the catalog at build time. No third-party scripts or audio requests on page load.
export const root = '/resources/podcast/';
const show = 'Optometrists Building Empires';
const cover = '/images/podcast-cover.webp';
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const links = '<div class="ob-links"><a href="https://podcasts.apple.com/us/podcast/optometrists-building-empires/id1762685070">Apple Podcasts ↗</a><a href="https://open.spotify.com/show/5w1H9BBwRXvBSSkexePYxG">Spotify ↗</a><a href="https://buildingempires.live/">Show website ↗</a><a href="https://feeds.transistor.fm/optometrists-building-empires">RSS ↗</a></div>';
export const slug = r => r.n ? 'episode-'+r.n : 'trailer';
const path = r => root+slug(r)+'/';
const label = r => r.n ? 'Episode '+r.n : 'Trailer';
const minutes = r => r.seconds < 60 ? r.seconds+' sec' : Math.round(r.seconds/60)+' min';
const date = r => new Date(r.date+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const topics = {
  'Schedule & recall':['How much room is left on your schedule?', 'Compare missed requests with available appointments before you add hours.', '/resources/roi-calculator/','Try the calculator'],
  'People & culture':['What keeps coming back to you?', 'Pick one task your team has to chase. We’ll map who does it and who checks it.', '/contact/?interest=operations','Discuss team support'],
  'Optical':['Who follows up on a late order?', 'Map one order from the lab to the patient pickup with an owner at each step.', '/contact/?interest=optical','Talk through an optical order'],
  'AI & technology':['Which step could your team safely automate?', 'Bring one routine task. We’ll identify what AI could draft and what a person should check.', '/contact/?interest=implementation','Explore an AI workflow'],
  'Practice ownership':['What would break if you took Friday off?', 'Bring the last task that followed you home. We’ll map how someone else could own it.', '/contact/?interest=operations','Discuss your practice']
};
function topic(r){
  if ([107,121,105].includes(r.n) || /schedule|recall|no.show|bookings/i.test(r.title)) return 'Schedule & recall';
  if ([118,120].includes(r.n) || /frame|optical|eyewear/i.test(r.title)) return 'Optical';
  if (/\bAI\b|automation|tech(nology)?\b|artificial intelligence/i.test(r.title)) return 'AI & technology';
  if (/staff|team|train|culture|hire|hiring|people|employee|leadership|talent/i.test(r.title)) return 'People & culture';
  return 'Practice ownership';
}
function player(r){
  return '<audio controls preload="none" aria-label="Play '+label(r)+'" data-episode="'+r.n+'" src="'+esc(r.audio)+'"></audio><div class="ob-links"><a href="'+esc(r.url)+'">Listen on Transistor ↗</a>'+(r.transcript?'<a href="'+path(r)+'#transcript">Read transcript</a>':'')+'</div>';
}
function row(r){
  return '<li class="ob-row" data-topic="'+esc(topic(r))+'" data-tx="'+Number(r.transcript)+'"><a href="'+path(r)+'"><span class="ob-index">'+(r.n?'#'+r.n:'Intro')+'</span><span><small>'+esc(topic(r))+' · '+date(r)+(r.transcript?' · Transcript':'')+'</small><strong>'+esc(r.title)+'</strong></span><span class="ob-min">'+minutes(r)+' ↗</span></a></li>';
}
const artwork = '<img class="ob-cover" width="420" height="420" src="'+cover+'" alt="Optometrists Building Empires with Ankit Patel">';
const series = {'@type':'PodcastSeries',name:show,url:'https://mybcat.com'+root,image:'https://mybcat.com'+cover};
export function hub(list){
  const r=list[0];
  const desc='Listen to Ankit Patel and optometry owners discuss staffing, patient access, optical operations and growing a practice. Browse episodes and available transcripts.';
  const body='<div class="ob"><section class="ob-grid"><div><small>MyBCAT podcast &nbsp; / &nbsp; Hosted by Ankit Patel</small><h1>Optometrists<br>Building Empires</h1><p>How do you grow an eye care practice without becoming the person who has to fix everything? Hear how owners handle staffing, patient flow and the next location.</p>'+links+'</div>'+artwork+'</section>'+
    '<section class="ob-card"><div><small>Latest · '+label(r)+' · '+minutes(r)+'</small><h2><a href="'+path(r)+'">'+esc(r.title)+'</a></h2></div><div>'+player(r)+'</div></section>'+
    '<section id="episodes"><h2>Find an episode</h2><div class="ob-tools"><label>Search episodes<input type="search" placeholder="Try staffing, a guest or #97" id="ob-find"></label><label>Practice issue<select id="ob-topic"><option value="">All topics</option>'+Object.keys(topics).filter(t=>list.some(r=>topic(r)===t)).map(t=>'<option>'+esc(t)+'</option>').join('')+'</select></label><label><input type="checkbox" id="ob-tx"> With transcripts</label></div><div class="ob-results"><span id="ob-count" role="status">'+list.filter(r=>r.n).length+' episodes + trailer</span><button id="ob-clear" type="button" hidden>Clear filters</button></div><ol class="ob-list">'+list.map(row).join('')+'</ol><button class="ob-btn" id="ob-more" hidden>More episodes</button></section>'+
    '<section class="ob-host"><h2>Meet your host</h2><p>Ankit Patel founded My Business Care Team and co-owns Classic Vision Care. He asks fellow operators how they make decisions inside a busy practice.</p><div class="ob-links"><a href="/about/">About Ankit</a><a href="https://linkedin.com/in/ankitpatel">LinkedIn ↗</a><a href="/resources/book/">His book</a><a href="/contact/?interest=operations">Talk about your practice →</a></div></section></div>';
  return {path:root,title:show+' Podcast | MyBCAT',desc,body,metadata:{...series,'@context':'https://schema.org'}};
}
export function episode(r,list,transcript=''){
  const t=topic(r), [question,text,base,action]=topics[t];
  const href=base.startsWith("/contact/")?base+"&amp;episode="+r.n:base;
  const more=list.filter(s=>s.n!==r.n&&topic(s)===t).slice(0,3);
  const body='<article class="ob"><a class="ob-back" href="'+root+'#episodes">← All episodes</a><section class="ob-grid ob-detail"><div><small>'+label(r)+' · '+date(r)+' · '+minutes(r)+'</small><h1>'+esc(r.title)+'</h1><p>'+esc(r.desc)+'</p>'+player(r)+'</div><a href="'+root+'">'+artwork+'</a></section>'+
    (r.transcript?'<section id="transcript">'+(transcript?'<details><summary>Read the episode transcript</summary><div class="ob-text">'+esc(transcript)+'</div></details>':'')+'<a href="'+esc(r.url)+'/transcript.txt">Open the publisher’s transcript ↗</a></section>':'')+
    '<section class="ob-card"><div><small>Put it to work · '+esc(t)+'</small><h2>'+question+'</h2><p>'+text+'</p></div><div><a class="ob-btn" data-ob-cta="'+r.n+'" href="'+href+'">'+action+' →</a></div></section>'+
    (more.length?'<h2>Keep listening</h2><ol class="ob-list">'+more.map(row).join('')+'</ol>':'')+links+'</article>';
  return {path:path(r),title:r.title+' · '+label(r)+' | MyBCAT',desc:label(r)+' of '+show+'. '+r.desc.slice(0,117).replace(/\s+\S*$/,'')+'…',body,
    metadata:{'@context':'https://schema.org','@type':'PodcastEpisode',name:r.title,description:r.desc,datePublished:r.date,url:'https://mybcat.com'+path(r),
      ...(r.n?{episodeNumber:r.n}:{}),partOfSeries:series,associatedMedia:{'@type':'AudioObject',contentUrl:r.audio,encodingFormat:'audio/mpeg',duration:'PT'+r.seconds+'S'}}};
}

// Browser QA for the generated tutorial; uses a separate invisible Electron window.
const fs=require('node:fs/promises'),path=require('node:path'),root=path.resolve(__dirname,"../..");
const release=require('../data/release.json');
const origin=process.env.CUBEBRICKS_DOCS_URL||'http://127.0.0.1:5174/CubeBricks/';
if(!process.versions.electron){
 (async()=>{
  const parent=path.join(root,'build/site-check');await fs.mkdir(parent,{recursive:true});const profile=await fs.mkdtemp(path.join(parent,'profile-'));
  const env={...process.env,CUBEBRICKS_SITE_CHECK_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
  const child=require('node:child_process').spawn(require(path.join(root,'node_modules/electron')),['--no-sandbox',__filename,...process.argv.slice(2)],{cwd:root,env,windowsHide:true,stdio:'inherit'});
  child.once('error',error=>{console.error(error);process.exitCode=1;});child.once('exit',async code=>{
   if(path.dirname(path.resolve(profile))!==parent||!path.basename(profile).startsWith('profile-'))throw Error('Unexpected profile cleanup');
   await fs.rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});process.exitCode=code??1;
  });
 })().catch(error=>{console.error(error);process.exitCode=1;});
}else{
 const {app,BrowserWindow}=require('electron'),profile=process.env.CUBEBRICKS_SITE_CHECK_PROFILE;
 app.setPath('userData',profile);app.setPath('sessionData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('enable-unsafe-swiftshader');
 app.whenReady().then(async()=>{
  const window=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{offscreen:true,backgroundThrottling:false}});
  async function saveVisibleScreenshot(filename){
   const image=await window.webContents.capturePage(),{width,height}=image.getSize(),pixels=image.toBitmap(),colors=new Map();
   let samples=0;
   // DOM geometry can remain valid even when an accidental page-wide filter
   // turns all rendered content white. Inspect the actual screenshot too.
   for(let y=16;y<height-16;y+=8)for(let x=16;x<width-24;x+=8){
    const offset=(y*width+x)*4,key=`${pixels[offset]>>5},${pixels[offset+1]>>5},${pixels[offset+2]>>5}`;
    colors.set(key,(colors.get(key)||0)+1);samples++;
   }
   await fs.writeFile(path.join(root,'build/site-check',filename),image.toPNG());
   const dominant=Math.max(...colors.values())/Math.max(1,samples);
   if(colors.size<8||dominant>.995)throw Error(`Blank rendered screenshot ${filename}: ${colors.size} colors, ${(dominant*100).toFixed(2)}% one color`);
  }
  const errors=[];window.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
  const pages=(await fs.readdir(path.join(root,'website/guide'))).filter(name=>name.endsWith('.md')).map(name=>'guide/'+name.slice(0,-3));
  const records=[];
  const community=[];
  for(const locale of ['', 'en/'])for(const dark of [true,false]){
   await window.loadURL(origin+locale);
   const result=await window.webContents.executeJavaScript(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    for(let i=0;i<150&&!document.querySelector('.community-qr-dialog');i++)await wait(30);
    document.documentElement.classList.toggle('dark',${dark});
    const section=document.querySelector('.community-section');if(!section)throw Error('Community cards missing');
    await Promise.all([...section.querySelectorAll('img')].map(image=>image.decode()));
    section.scrollIntoView({block:'center'});await wait(500);section.scrollIntoView({block:'center'});await wait(100);
    const rootFilter=getComputedStyle(document.documentElement).filter,bodyFilter=getComputedStyle(document.body).filter;
    if(rootFilter!=='none'||bodyFilter!=='none')throw Error('Page-wide image filter: '+rootFilter+' / '+bodyFilter);
    return {locale:document.documentElement.lang,dark:${dark},cards:section.querySelectorAll('.community-card').length,rootFilter,bodyFilter};
   })()`);
   if(result.cards!==4)throw Error('Expected four community cards');
   await saveVisibleScreenshot(`community-${locale?'en':'zh'}-${dark?'dark':'light'}.png`);
   community.push(result);
  }
  if(process.argv.includes('--community-only')){
   console.log(JSON.stringify({community,renderedScreenshots:4,blankImageGuard:true}));app.exit(0);return;
  }
  for(const page of ['','features','workflow','download','changelog','about',...pages,'reference/']){
   await window.loadURL(origin+page);
   const record=await window.webContents.executeJavaScript(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)),deadline=performance.now()+15000;
    while(!document.querySelector('.VPHomeHero,.vp-doc h1')){if(performance.now()>deadline)throw Error('Page content did not mount');await wait(50);}
    await wait(100);
    const images=[...document.querySelectorAll('img')];images.forEach(image=>image.loading='eager');await Promise.all(images.map(image=>image.decode().catch(()=>{})));
    return {title:document.title,heading:document.querySelector('.vp-doc h1')?.textContent,images:images.length,missing:images.filter(image=>!image.naturalWidth).map(image=>image.src),overflow:document.documentElement.scrollWidth>innerWidth+1,notFound:Boolean(document.querySelector('.NotFound'))};
   })()`);
   if(!record.title||!record.images||record.missing.length||record.overflow||record.notFound){
    await fs.writeFile(path.join(root,'build/site-check/page-failure.png'),(await window.webContents.capturePage()).toPNG());
    const outside=await window.webContents.executeJavaScript(`[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(e).position!=='fixed').slice(0,12).map(e=>({tag:e.tagName,class:e.className,right:e.getBoundingClientRect().right,text:e.textContent.slice(0,80)}))`);
    throw Error(`Page failed ${page}: ${JSON.stringify({record,outside})}`);
   }
   records.push({page,...record});
  }
  await window.loadURL(origin+'guide/modifiers');await new Promise(r=>setTimeout(r,300));
  const lightbox=await window.webContents.executeJavaScript(`(async()=>{document.querySelector('.cb-screenshot-open').click();await new Promise(r=>setTimeout(r,80));const open=Boolean(document.querySelector('.cb-lightbox'));window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await new Promise(r=>setTimeout(r,30));return open&&!document.querySelector('.cb-lightbox');})()`);
  if(!lightbox)throw Error('Screenshot lightbox failed');
  const search=await window.webContents.executeJavaScript(`(async()=>{
   const wait=ms=>new Promise(r=>setTimeout(r,ms));document.querySelector('.VPNavBarSearch button').click();
   const deadline=performance.now()+10000;while(!document.querySelector('#localsearch-input')){if(performance.now()>deadline)throw Error('Search input missing');await wait(50);}
   const input=document.querySelector('#localsearch-input');input.value='对称';input.dispatchEvent(new Event('input',{bubbles:true}));
   const resultDeadline=performance.now()+15000;while(!document.querySelector('.VPLocalSearchBox a')){if(performance.now()>resultDeadline)throw Error('Search failed: '+document.querySelector('.VPLocalSearchBox')?.textContent);await wait(100);}
   const links=[...document.querySelectorAll('.VPLocalSearchBox a')].map(a=>({text:a.textContent,href:a.getAttribute('href')}));
   window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return links;
  })()`);
  if(!search.length)throw Error('Chinese search returned no matches');
  await window.loadURL(origin+'workflow');
  const comparison=await window.webContents.executeJavaScript(`(async()=>{
    const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const labels=[];
    for(const button of document.querySelectorAll('.scenario-tabs button')){
      button.click();await wait();labels.push(document.querySelector('#scenario-panel h3').textContent);
      if(button.getAttribute('aria-selected')!=='true'||!document.querySelector('#scenario-panel .cb-flow'))throw Error('Workflow tab failed');
    }
    return labels;
  })()`);
  if(new Set(comparison).size!==3)throw Error('Workflow scenarios did not change');
  await window.loadURL(origin+'download');
  const download=await window.webContents.executeJavaScript(`({link:document.querySelector('.download-primary').href,hash:document.querySelector('.checksum code').textContent.trim(),width:document.documentElement.scrollWidth,viewport:innerWidth})`);
  if(download.link!==release.url||download.hash.trim()!==release.sha256||!/^[a-f0-9]{64}$/.test(download.hash.trim()))throw Error('Download metadata mismatch');
  await window.loadURL(origin);await new Promise(r=>setTimeout(r,650));
  const expanded=await window.webContents.executeJavaScript(`({height:document.querySelector('.cb-home-banner').getBoundingClientRect().height,blur:getComputedStyle(document.querySelector('.cb-home-banner-image')).filter,logo:document.querySelector('.VPHomeHero .image-src').getBoundingClientRect().toJSON()})`);
  await saveVisibleScreenshot('hero-expanded.png');
  await new Promise(r=>setTimeout(r,2700));
  const compact=await window.webContents.executeJavaScript(`({height:document.querySelector('.cb-home-banner').getBoundingClientRect().height,blur:getComputedStyle(document.querySelector('.cb-home-banner-image')).filter,logo:document.querySelector('.VPHomeHero .image-src').getBoundingClientRect().toJSON()})`);
  if(expanded.height<compact.height+80||!compact.blur.includes('8px'))throw Error('Home banner did not collapse and blur');
  if(expanded.logo.width<compact.logo.width+100||compact.logo.left<expanded.logo.left+100)throw Error('Home logo did not resize and move');
  const underlined=await window.webContents.executeJavaScript(`[...document.querySelectorAll('.VPHome a')].filter(link=>getComputedStyle(link).textDecorationLine!=='none').map(link=>link.textContent)`);
  if(underlined.length)throw Error('Homepage links still have underlines');
  await window.webContents.executeJavaScript(`window.scrollTo(0,0);window.dispatchEvent(new WheelEvent('wheel',{deltaY:-300,bubbles:true,cancelable:true}))`);await new Promise(r=>setTimeout(r,600));
  const reopened=await window.webContents.executeJavaScript(`document.querySelector('.cb-home-banner').getBoundingClientRect().height`);
  if(reopened<compact.height+80)throw Error('Top overscroll did not expand banner');
  await window.webContents.executeJavaScript(`window.dispatchEvent(new WheelEvent('wheel',{deltaY:300,bubbles:true,cancelable:true}))`);await new Promise(r=>setTimeout(r,600));
  await fs.writeFile(path.join(root,'build/site-check/home-desktop.png'),(await window.webContents.capturePage()).toPNG());
  const gallery=await window.webContents.executeJavaScript(`(async()=>{
    const seen=[];for(const button of document.querySelectorAll('.studio-tabs button')){button.click();await new Promise(r=>setTimeout(r,60));seen.push(document.querySelector('#studio-preview img').getAttribute('src'));}return seen;
  })()`);
  if(new Set(gallery).size!==3)throw Error('Workspace gallery did not change');
  await window.loadURL(origin+'workflow');await new Promise(r=>setTimeout(r,200));
  await fs.writeFile(path.join(root,'build/site-check/workflow-desktop.png'),(await window.webContents.capturePage()).toPNG());
  await window.loadURL(origin+'download');await new Promise(r=>setTimeout(r,200));
  await fs.writeFile(path.join(root,'build/site-check/download-desktop.png'),(await window.webContents.capturePage()).toPNG());
  window.setSize(390,844);await window.loadURL(origin+'guide/modifiers');await new Promise(r=>setTimeout(r,350));
  const mobile=await window.webContents.executeJavaScript(`({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,menu:!!document.querySelector('.VPNavBarHamburger')})`);
  if(mobile.scrollWidth>mobile.width+1)throw Error('Mobile horizontal overflow');
  await fs.writeFile(path.join(root,'build/site-check/modifiers-mobile.png'),(await window.webContents.capturePage()).toPNG());
  for(const page of ['','workflow','features','download']){
    await window.loadURL(origin+page);await new Promise(r=>setTimeout(r,200));
    if(await window.webContents.executeJavaScript(`document.documentElement.scrollWidth>innerWidth+1`))throw Error('Mobile horizontal overflow: '+page);
    if(page==='')await saveVisibleScreenshot('home-mobile.png');
  }
  window.setSize(1440,1000);
  const englishPages=[];
  for(const page of ['en/','en/features','en/workflow','en/download','en/changelog','en/about','en/guide/']){
    await window.loadURL(origin+page);await new Promise(r=>setTimeout(r,150));
    const result=await window.webContents.executeJavaScript(`(()=>{
      const untranslated=[],walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode,parent=node.parentElement;
        if(!parent||parent.closest('script,style')||!parent.getClientRects().length)continue;
        const text=node.textContent.replaceAll('简体中文','').replaceAll('中文','');
        if(/[\\u3400-\\u9fff]/.test(text))untranslated.push(node.textContent.trim());
      }
      return {lang:document.documentElement.lang,overflow:document.documentElement.scrollWidth>innerWidth+1,untranslated,
        notFound:Boolean(document.querySelector('.NotFound')),title:document.title};
    })()`);
    if(result.lang!=='en-US'||result.overflow||result.untranslated.length||result.notFound)throw Error('English page failed: '+page+' '+JSON.stringify(result));
    englishPages.push({page,...result});
  }
  const changelogs=[];
  for(const page of ['changelog','en/changelog']){
    await window.loadURL(origin+page);await new Promise(r=>setTimeout(r,100));
    const result=await window.webContents.executeJavaScript(`(()=>{
      const badges=[...document.querySelectorAll('.change-label')];
      return {cards:document.querySelectorAll('.release-card').length,kinds:[...new Set(badges.map(b=>b.dataset.kind))],
        white:badges.every(b=>getComputedStyle(b).color==='rgb(255, 255, 255)'),
        rounded:badges.every(b=>parseFloat(getComputedStyle(b).borderRadius)>0),
        fitting:badges.every(b=>b.scrollWidth<=b.clientWidth+1),
        twoCharacters:badges.every(b=>b.textContent.trim().length===2),width:document.querySelector('.release-card').getBoundingClientRect().width};
    })()`);
    if(result.cards!==9||result.kinds.length!==5||!result.white||!result.rounded||!result.fitting||result.width<850||page==='changelog'&&!result.twoCharacters)throw Error('Release cards failed: '+JSON.stringify(result));
    changelogs.push({page,...result});
    await fs.writeFile(path.join(root,`build/site-check/${page.startsWith('en/')?'changelog-en':'changelog-zh'}.png`),(await window.webContents.capturePage()).toPNG());
  }
  await window.loadURL(origin+'en/');await new Promise(r=>setTimeout(r,350));
  await saveVisibleScreenshot('home-english.png');
  const languageSwitch=await window.webContents.executeJavaScript(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    for(const language of ['zh-CN','en-US']){
      document.querySelector('.VPNavBarTranslations button').click();await wait(60);
      const link=document.querySelector('.VPNavBarTranslations a');if(!link)throw Error('Language link missing');link.click();
      const deadline=performance.now()+5000;
      while(document.documentElement.lang!==language){if(performance.now()>deadline)throw Error('Language switch failed');await wait(30);}
      if(document.querySelector('.NotFound'))throw Error('Language switch opened a missing page');
    }
    return true;
  })()`);
  await window.loadURL(origin+'en/features');await new Promise(r=>setTimeout(r,150));
  const englishSearch=await window.webContents.executeJavaScript(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));document.querySelector('.VPNavBarSearch button').click();
    const deadline=performance.now()+15000;
    while(!document.querySelector('#localsearch-input')){if(performance.now()>deadline)throw Error('English search input missing');await wait(40);}
    const input=document.querySelector('#localsearch-input');input.value='animation';input.dispatchEvent(new Event('input',{bubbles:true}));
    while(!document.querySelector('.VPLocalSearchBox a')){if(performance.now()>deadline)throw Error('English search returned no results');await wait(60);}
    const links=[...document.querySelectorAll('.VPLocalSearchBox a')].map(a=>a.getAttribute('href'));
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return links;
  })()`);
  if(!englishSearch.length||englishSearch.some(link=>!link.includes('/en/')))throw Error('English search used the wrong locale index');
  window.setSize(390,844);
  for(const page of ['en/','en/workflow','en/download','en/changelog']){
    await window.loadURL(origin+page);await new Promise(r=>setTimeout(r,150));
    if(await window.webContents.executeJavaScript(`document.documentElement.scrollWidth>innerWidth+1`))throw Error('English mobile overflow: '+page);
    if(page==='en/changelog')await fs.writeFile(path.join(root,'build/site-check/changelog-mobile.png'),(await window.webContents.capturePage()).toPNG());
  }
  await fs.writeFile(path.join(root,'build/site-check/report.json'),JSON.stringify({origin,pages:records,community,englishPages,changelogs,languageSwitch,englishSearch,lightbox,comparison,gallery,download,search:search.slice(0,8),banner:{expanded,compact,reopened},mobile,errors},null,2));
  if(errors.length)throw Error(errors.join('\n'));
  console.log(JSON.stringify({pages:records.length,englishPages:englishPages.length,changelogCards:changelogs[0].cards,languageSwitch,lightbox,chineseSearch:search.length,mobile,errors:errors.length}));app.exit(0);
 }).catch(error=>{console.error(error);app.exit(1);});
}

// Browser QA for the generated tutorial; uses a separate invisible Electron window.
const fs=require('node:fs/promises'),path=require('node:path'),root=path.resolve(__dirname,'../..');
const origin=process.env.CUBEBRICKS_DOCS_URL||'http://127.0.0.1:5174/CubeBricks/';
if(!process.versions.electron){
 (async()=>{
  const parent=path.join(root,'build/site-check');await fs.mkdir(parent,{recursive:true});const profile=await fs.mkdtemp(path.join(parent,'profile-'));
  const env={...process.env,CUBEBRICKS_SITE_CHECK_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
  const child=require('node:child_process').spawn(require(path.join(root,'node_modules/electron')),['--no-sandbox',__filename],{cwd:root,env,windowsHide:true,stdio:'inherit'});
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
  const errors=[];window.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
  const pages=(await fs.readdir(path.join(root,'website/guide'))).filter(name=>name.endsWith('.md')).map(name=>'guide/'+name.slice(0,-3));
  const records=[];
  for(const page of ['','features','workflow','download','changelog','about',...pages,'reference/']){
   await window.loadURL(origin+page);
   const record=await window.webContents.executeJavaScript(`(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)),deadline=performance.now()+15000;
    while(!document.querySelector('.VPHomeHero,.vp-doc h1')){if(performance.now()>deadline)throw Error('Page content did not mount');await wait(50);}
    await wait(100);
    const images=[...document.querySelectorAll('img')];images.forEach(image=>image.loading='eager');await Promise.all(images.map(image=>image.decode().catch(()=>{})));
    return {title:document.title,heading:document.querySelector('.vp-doc h1')?.textContent,images:images.length,missing:images.filter(image=>!image.naturalWidth).map(image=>image.src),overflow:document.documentElement.scrollWidth>innerWidth+1,notFound:Boolean(document.querySelector('.NotFound'))};
   })()`);
   if(!record.title||!record.images||record.missing.length||record.overflow||record.notFound)throw Error(`Page failed ${page}: ${JSON.stringify(record)}`);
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
  if(!download.link.endsWith('CubeBricks-v0.2.4-beta-win-x64-setup.exe')||!/^[a-f0-9]{64}$/.test(download.hash))throw Error('Download metadata missing');
  await window.loadURL(origin);await new Promise(r=>setTimeout(r,650));
  const expanded=await window.webContents.executeJavaScript(`({height:document.querySelector('.cb-home-banner').getBoundingClientRect().height,blur:getComputedStyle(document.querySelector('.cb-home-banner-image')).filter,logo:document.querySelector('.VPHomeHero .image-src').getBoundingClientRect().toJSON()})`);
  await fs.writeFile(path.join(root,'build/site-check/hero-expanded.png'),(await window.webContents.capturePage()).toPNG());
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
    if(page==='')await fs.writeFile(path.join(root,'build/site-check/home-mobile.png'),(await window.webContents.capturePage()).toPNG());
  }
  await fs.writeFile(path.join(root,'build/site-check/report.json'),JSON.stringify({origin,pages:records,lightbox,comparison,gallery,download,search:search.slice(0,8),banner:{expanded,compact,reopened},mobile,errors},null,2));
  if(errors.length)throw Error(errors.join('\n'));
  console.log(JSON.stringify({pages:records.length,lightbox,chineseSearch:search.length,mobile,errors:errors.length}));app.exit(0);
 }).catch(error=>{console.error(error);app.exit(1);});
}

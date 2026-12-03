// Use the actual desktop journal and preload in an isolated, invisible process.
// The BrowserWindow wrapper forces show:false before construction.
const fs=require('node:fs/promises'),syncFs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,"../.."),parent=path.join(root,'build/tutorial-native');
const archive='D:/CubeBricks-Tutorial-Originals/0.2.4-beta-20261130';
if(!process.versions.electron){
  (async()=>{
    await fs.mkdir(parent,{recursive:true});const profile=await fs.mkdtemp(path.join(parent,'profile-'));
    const env={...process.env,CUBEBRICKS_TUTORIAL_NATIVE:profile};delete env.ELECTRON_RUN_AS_NODE;
    const child=require('node:child_process').spawn(require(path.join(root,'node_modules/electron')),['--no-sandbox',__filename],{cwd:root,env,windowsHide:true,stdio:'inherit'});
    child.once('error',error=>{console.error(error);process.exitCode=1;});
    child.once('exit',async code=>{
      if(path.dirname(path.resolve(profile))!==parent||!path.basename(profile).startsWith('profile-'))throw Error('Unexpected profile');
      await fs.rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:150});process.exitCode=code??1;
    });
  })().catch(error=>{console.error(error);process.exitCode=1;});
}else{
  const electron=require('electron'),{app}=electron,profile=process.env.CUBEBRICKS_TUTORIAL_NATIVE;
  if(!profile||path.dirname(path.resolve(profile))!==parent)throw Error('Missing isolated profile');
  app.setPath('userData',profile);app.setPath('sessionData',profile);app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');app.commandLine.appendSwitch('force-device-scale-factor','1');
  let capturedWindow=null;
  class InvisibleWindow extends electron.BrowserWindow{
    constructor(options){super({...options,show:false,frame:false,width:1600,height:1000,
      webPreferences:{...options.webPreferences,offscreen:true,backgroundThrottling:false}});capturedWindow=this;console.log('Created isolated invisible desktop window');this.show=()=>{};this.focus=()=>{};}
  }
  const Module=require('node:module'),originalLoad=Module._load,facade=Object.create(electron);
  Object.defineProperty(facade,'BrowserWindow',{value:InvisibleWindow});
  Module._load=function(id,...rest){return id==='electron'?facade:originalLoad.call(this,id,...rest);};
  const timeout=setTimeout(()=>{console.error('Project flow capture timed out');app.exit(1);},180000);
  require(path.join(root,'electron/main.cjs'));
  console.log('Loaded desktop main; ready:',app.isReady());
  app.whenReady().then(async()=>{
    for(let i=0;i<400&&!capturedWindow;i++)await new Promise(resolve=>setTimeout(resolve,50));
    if(!capturedWindow)throw Error('Isolated main did not construct a window');
    const window=capturedWindow,contents=window.webContents;
    if(contents.isLoading())await new Promise(resolve=>contents.once('did-finish-load',resolve));
    const run=path.join(archive,new Date().toISOString().replace(/[:.]/g,'-'));await fs.mkdir(run,{recursive:true});
    const manifest={version:require(path.join(root,'package.json')).version,method:'isolated actual desktop application',screenshots:[]};
    const capture=async(name,selector)=>{
      await new Promise(resolve=>setTimeout(resolve,650));
      const clip=await contents.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.max(0,Math.floor(r.x)),y:Math.max(0,Math.floor(r.y)),width:Math.ceil(r.width),height:Math.ceil(r.height)};})()`);
      const original=path.join(run,`${name}.original.png`);await fs.writeFile(original,(await contents.capturePage()).toPNG(),{flag:'wx'});
      await fs.writeFile(path.join(root,'website/public/screenshots',`${name}.png`),(await contents.capturePage(clip)).toPNG());
      manifest.screenshots.push({name,original,clip,arrows:[]});await fs.writeFile(path.join(run,'manifest.json'),JSON.stringify(manifest,null,2));console.log(`Captured ${name}; original: ${original}`);
    };
    const initial=await contents.executeJavaScript(`(async()=>{
      const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));
      while($('#startupCover'))await wait(25);
      window.CubeBricks.config.set('application.language','zh-Hans');$('[data-action="theme"]').click();$('[data-settings-page="appearance"]').click();$('[data-preset="violet"]').click();window.CubeBricks.config.set('application.theme-mode','dark');$('#themeDialog').close();
      $('[data-home-format="bedrock_entity"]').click();$('#newModelProjectName').value='UV重排示例';$('#newModelProjectForm').requestSubmit();await wait(150);
      const {state}=await import('./editor/state.js');
      $('[data-action="addCube"]').click();$('[data-action="addCube"]').click();
      for(const [name,color]of[['旧版底色','#9061c9'],['旧版细节','#ebc54c']]){
        $('[data-action="createTexture"]').click();$('#textureCreateType').value='solid';$('#textureCreateName').value=name;$('#textureCreateColor').value=color;$('#textureCreateWidth').value='16';$('#textureCreateHeight').value='16';$('#textureCreateForm').requestSubmit();await wait(200);
      }
      state.project.elements.forEach((cube,index)=>{cube.uvMode='face';cube.autoUv=false;cube.faces=Object.fromEntries(['north','east','south','west','up','down'].map((face,n)=>[face,{texture:'#'+state.textureAssets[index]._uid,uv:[(n%3)*4,Math.floor(n/3)*4,(n%3)*4+4,Math.floor(n/3)*4+4],rotation:0}]));});
      $('[data-action="createTexture"]').click();$('#textureCreateType').value='template';$('#textureCreateName').value='合并模板';$('#textureTemplateBoxUv').checked=false;$('#textureTemplateSelectedOnly').checked=false;$('#textureTemplateKeepMulti').checked=true;$('#textureTemplateKeepLayers').checked=false;$('#textureCreateForm').requestSubmit();
      await wait(1200);
      const journalId=$('.project-tab.active[data-project-tab]').dataset.projectTab;
      $('[data-action="history"]').click();
      for(let i=0;i<250;i++){await wait(40);if($('#projectHistoryGraph .history-uv-remap-marker'))break;}
      const graph=await window.cubeBricksDesktop.projectHistoryGraph({journalId});
      const record=graph.nodes.find(node=>node.uvRemap);if(!record)throw Error('No actual UV remap record');
      return{journalId,record};
    })()`);
    await capture('cbuv-history','#projectHistoryDialog');
    const recordPath=path.join(profile,'working-projects/projects',initial.journalId,initial.record.uvRemap.file);
    const record=JSON.parse(await fs.readFile(recordPath,'utf8'));
    await contents.executeJavaScript(`(async()=>{
      const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));$('#closeProjectHistory').click();
      for(let i=0;i<5;i++){$('[data-action="addCube"]').click();await wait(120);}
      await wait(800);$('[data-action="undo"]').click();await wait(250);$('[data-action="undo"]').click();await wait(250);$('[data-action="addCube"]').click();await wait(300);
      $('[data-action="undo"]').click();await wait(250);$('[data-action="addGroup"]').click();await wait(300);$('[data-action="history"]').click();await wait(800);
    })()`);
    await capture('history','#projectHistoryDialog');
    await contents.executeJavaScript(`(()=>{const marker=document.querySelector('#projectHistoryGraph .is-current');const rect=marker.getBoundingClientRect();marker.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:rect.x+10,clientY:rect.y+10}));})()`);
    await capture('history-menu','#projectHistoryDialog');
    await contents.executeJavaScript(`(async()=>{
      const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));$('#closeProjectHistory').click();$('#newProjectTab').click();await wait(100);$('#homeTools').click();
      const record=${JSON.stringify(record)},drop=(element,files)=>{const transfer=new DataTransfer();files.forEach(file=>transfer.items.add(file));element.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));};
      drop($('[data-uv-map-drop]'),[new File([JSON.stringify(record)],'示例UV重排.cbuv')]);await wait(500);
      const groups=[...document.querySelectorAll('[data-source-texture]')];
      groups.forEach((group,index)=>{const image=document.createElement('canvas');image.width=image.height=16;const ctx=image.getContext('2d');ctx.fillStyle=index?'#ebc54c':'#9061c9';ctx.fillRect(0,0,16,16);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,4,4);const bytes=Uint8Array.from(atob(image.toDataURL('image/png').split(',')[1]),ch=>ch.charCodeAt(0));drop(group,[new File([bytes],index?'细节.png':'底色.png',{type:'image/png'})]);});await wait(500);
      if(!document.querySelector('[data-uv-preview-side="after"][data-uv-preview-drawn]'))throw Error('UV preview did not render');
    })()`);
    await capture('uv-remap','#homeToolsDialog');
    await contents.executeJavaScript(`(()=>{document.querySelector('[data-source-texture]')?.scrollIntoView({block:'start'});})()`);
    await capture('uv-remap-inputs','#homeToolsDialog');
    console.log(`Native screenshot archive: ${run}`);clearTimeout(timeout);app.exit(0);
  }).catch(error=>{console.error(error);clearTimeout(timeout);app.exit(1);});
}
